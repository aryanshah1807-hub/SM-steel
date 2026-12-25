import io
import json
import os
from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.auth import check_rate_limit, create_access_token, get_current_user, pwd_context, require_admin
from app.db import get_db
from app.stock_engine import MIN_GO_LIVE_DATE, recalculate_spec_stock

app = FastAPI(title="Steel Inventory Management API", version="1.0.0")

cors_origins = os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- Pydantic Schemas ---
class LoginRequest(BaseModel):
    username: str
    password: str

class UserCreate(BaseModel):
    username: str = Field(..., min_length=2, max_length=50)
    password: str = Field(..., min_length=4)
    full_name: str = Field(..., min_length=2, max_length=100)
    role: str = Field("EMPLOYEE", pattern="^(ADMIN|EMPLOYEE)$")

class UserUpdate(BaseModel):
    is_active: Optional[bool] = None
    password: Optional[str] = None

class CategoryCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)

class SpecCreate(BaseModel):
    category_id: int
    name: str = Field(..., min_length=2, max_length=150)
    min_stock_tonnes: Decimal = Field(Decimal("0.000"), ge=0)
    initial_stock_tonnes: Decimal = Field(Decimal("0.000"))

class SpecUpdate(BaseModel):
    name: Optional[str] = None
    min_stock_tonnes: Optional[Decimal] = None
    is_active: Optional[bool] = None

class TransactionCreate(BaseModel):
    specification_id: int
    quantity: Decimal = Field(..., gt=0)
    transaction_date: date
    party_id: Optional[int] = None
    reference_number: Optional[str] = None
    remarks: Optional[str] = None
    override_negative: bool = False
    override_reason: Optional[str] = None

class TransactionEdit(BaseModel):
    quantity: Optional[Decimal] = Field(None, gt=0)
    transaction_date: Optional[date] = None
    party_id: Optional[int] = None
    reference_number: Optional[str] = None
    remarks: Optional[str] = None
    reason: str = Field(..., min_length=2, max_length=500)
    override_negative: bool = False

class ReasonBody(BaseModel):
    reason: str = Field(..., min_length=2, max_length=500)
    override_negative: bool = False

class AdjustmentCreate(BaseModel):
    specification_id: int
    adjustment_date: date
    physical_count: Decimal
    reason: str = Field(..., min_length=2, max_length=500)

class OpeningBalanceCorrect(BaseModel):
    specification_id: int
    new_quantity: Decimal
    reason: str = Field(..., min_length=2, max_length=500)

class PartyCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    phone: Optional[str] = None

class SettingsUpdate(BaseModel):
    edit_lock_date: Optional[str] = None
    large_entry_threshold_tonnes: Optional[str] = None

def _check_edit_lock(db: Session, tx_date: date):
    lock_val = db.execute(text("SELECT setting_value FROM settings WHERE setting_key = 'edit_lock_date'")).scalar()
    if lock_val:
        lock_dt = date.fromisoformat(lock_val)
        if tx_date <= lock_dt:
            raise HTTPException(status_code=403, detail=f"Transactions on or before {lock_val} are locked by Admin.")

def _log_audit(db: Session, user_id: int, action: str, entity_type: str, entity_id: str, details: dict):
    db.execute(
        text("INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details) VALUES (:uid, :act, :et, :eid, CAST(:det AS jsonb))"),
        {"uid": user_id, "act": action, "et": entity_type, "eid": str(entity_id), "det": json.dumps(details, default=str)}
    )

# --- Auth Endpoints ---
@app.post("/api/v1/auth/login")
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    check_rate_limit(request)
    user = db.execute(
        text("""SELECT u.id, u.username, u.password_hash, u.full_name, u.is_active, r.name AS role
                FROM users u JOIN roles r ON u.role_id = r.id WHERE u.username = :u"""),
        {"u": body.username}
    ).mappings().first()
    if not user or not user["is_active"] or not pwd_context.verify(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid username or password")
    token = create_access_token({"sub": str(user["id"]), "role": user["role"]})
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user["id"], "username": user["username"], "full_name": user["full_name"], "role": user["role"]}
    }

@app.get("/api/v1/auth/me")
def me(current_user: dict = Depends(get_current_user)):
    return current_user

# --- Users (Admin) ---
@app.get("/api/v1/users")
def list_users(db: Session = Depends(get_db), _: dict = Depends(require_admin)):
    rows = db.execute(
        text("SELECT u.id, u.username, u.full_name, u.is_active, u.created_at, r.name AS role FROM users u JOIN roles r ON u.role_id = r.id ORDER BY u.id")
    ).mappings().all()
    return [dict(r) for r in rows]

@app.post("/api/v1/users")
def create_user(body: UserCreate, db: Session = Depends(get_db), admin: dict = Depends(require_admin)):
    role_id = 1 if body.role == "ADMIN" else 2
    pw_hash = pwd_context.hash(body.password)
    try:
        new_id = db.execute(
            text("INSERT INTO users (username, password_hash, full_name, role_id) VALUES (:u, :p, :fn, :rid) RETURNING id"),
            {"u": body.username, "p": pw_hash, "fn": body.full_name, "rid": role_id}
        ).scalar()
        _log_audit(db, admin["id"], "CREATE_USER", "user", new_id, {"username": body.username, "role": body.role})
        db.commit()
        return {"id": new_id, "username": body.username, "role": body.role}
    except Exception:
        db.rollback()
        raise HTTPException(status_code=400, detail="Username already exists")

@app.patch("/api/v1/users/{user_id}")
def update_user(user_id: int, body: UserUpdate, db: Session = Depends(get_db), admin: dict = Depends(require_admin)):
    if body.is_active is not None:
        db.execute(text("UPDATE users SET is_active = :ia WHERE id = :uid"), {"ia": body.is_active, "uid": user_id})
    if body.password:
        db.execute(text("UPDATE users SET password_hash = :p WHERE id = :uid"), {"p": pwd_context.hash(body.password), "uid": user_id})
    _log_audit(db, admin["id"], "UPDATE_USER", "user", user_id, body.model_dump(exclude={"password"}))
    db.commit()
    return {"status": "updated"}

# --- Categories & Specifications ---
@app.get("/api/v1/categories")
def list_categories(db: Session = Depends(get_db), _: dict = Depends(get_current_user)):
    return [dict(r) for r in db.execute(text("SELECT * FROM steel_categories ORDER BY name")).mappings().all()]

@app.post("/api/v1/categories")
def create_category(body: CategoryCreate, db: Session = Depends(get_db), admin: dict = Depends(require_admin)):
    try:
        new_id = db.execute(text("INSERT INTO steel_categories (name) VALUES (:n) RETURNING id"), {"n": body.name.strip().upper()}).scalar()
        db.commit()
        return {"id": new_id, "name": body.name.strip().upper()}
    except Exception:
        db.rollback()
        raise HTTPException(status_code=400, detail="Category already exists")

@app.get("/api/v1/specifications")
def list_specifications(
    category_id: Optional[int] = None,
    q: Optional[str] = None,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user)
):
    sql = """SELECT s.id, s.category_id, c.name AS category_name, s.name, s.legacy_name,
                    s.min_stock_tonnes, s.is_active, COALESCE(cs.current_stock_tonnes, 0.000) AS current_stock_tonnes
             FROM steel_specifications s
             JOIN steel_categories c ON s.category_id = c.id
             LEFT JOIN vw_current_stock cs ON cs.specification_id = s.id
             WHERE 1=1"""
    params = {}
    if category_id:
        sql += " AND s.category_id = :cid"
        params["cid"] = category_id
    if q:
        sql += " AND (s.name LIKE :q OR c.name LIKE :q)"
        params["q"] = f"%{q}%"
    sql += " ORDER BY c.name, s.name"
    return [dict(r) for r in db.execute(text(sql), params).mappings().all()]

@app.post("/api/v1/specifications")
def create_specification(body: SpecCreate, db: Session = Depends(get_db), admin: dict = Depends(require_admin)):
    try:
        sid = db.execute(
            text("INSERT INTO steel_specifications (category_id, name, min_stock_tonnes) VALUES (:cid, :n, :m) RETURNING id"),
            {"cid": body.category_id, "n": body.name.strip().upper(), "m": body.min_stock_tonnes}
        ).scalar()
        db.execute(
            text("INSERT INTO opening_balances (specification_id, godown_id, balance_date, quantity_tonnes, updated_by) VALUES (:sid, 1, '2026-12-05', :q, :uid)"),
            {"sid": sid, "q": body.initial_stock_tonnes, "uid": admin["id"]}
        )
        _log_audit(db, admin["id"], "CREATE_SPEC", "specification", sid, body.model_dump())
        db.commit()
        return {"id": sid, "name": body.name.strip().upper()}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Could not create specification: {e}")

@app.patch("/api/v1/specifications/{spec_id}")
def update_specification(spec_id: int, body: SpecUpdate, db: Session = Depends(get_db), admin: dict = Depends(require_admin)):
    if body.name is not None:
        db.execute(text("UPDATE steel_specifications SET name = :n WHERE id = :id"), {"n": body.name.strip().upper(), "id": spec_id})
    if body.min_stock_tonnes is not None:
        db.execute(text("UPDATE steel_specifications SET min_stock_tonnes = :m WHERE id = :id"), {"m": body.min_stock_tonnes, "id": spec_id})
    if body.is_active is not None:
        db.execute(text("UPDATE steel_specifications SET is_active = :a WHERE id = :id"), {"a": body.is_active, "id": spec_id})
    db.commit()
    return {"status": "updated"}

@app.delete("/api/v1/specifications/{spec_id}")
def delete_specification(spec_id: int, db: Session = Depends(get_db), admin: dict = Depends(require_admin)):
    try:
        db.execute(text("DELETE FROM transaction_edit_history WHERE transaction_id IN (SELECT TransactionID FROM inventory_transactions WHERE SpecificationID = :id)"), {"id": spec_id})
        db.execute(text("DELETE FROM inventory_transactions WHERE SpecificationID = :id"), {"id": spec_id})
        db.execute(text("DELETE FROM daily_stock_summary WHERE specification_id = :id"), {"id": spec_id})
        db.execute(text("DELETE FROM opening_balances WHERE specification_id = :id"), {"id": spec_id})
        db.execute(text("DELETE FROM steel_specifications WHERE id = :id"), {"id": spec_id})
        db.commit()
        return {"status": "deleted"}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

# --- Purchases & Sales ---
def _create_tx(tx_type: str, body: TransactionCreate, idempotency_key: Optional[str], db: Session, user: dict):
    _check_edit_lock(db, body.transaction_date)

    if idempotency_key:
        existing = db.execute(
            text('SELECT "TransactionID", "SpecificationID", "TransactionType", "Quantity", "TransactionDate" FROM inventory_transactions WHERE "IdempotencyKey" = :ik'),
            {"ik": idempotency_key}
        ).mappings().first()
        if existing:
            return dict(existing)

    if tx_type == "SALE" and body.override_negative and user["role"] != "ADMIN":
        raise HTTPException(status_code=403, detail="Only Administrators can override negative stock blocks")

    try:
        tx_id = db.execute(
            text("""INSERT INTO inventory_transactions
                    ("SpecificationID", "TransactionType", "Quantity", "TransactionDate", "ReferenceNumber", "PartyID", "Remarks", "IdempotencyKey", "CreatedBy")
                    VALUES (:sid, :tt, :q, :td, :ref, :pid, :rem, :ik, :uid) RETURNING "TransactionID" """),
            {
                "sid": body.specification_id, "tt": tx_type, "q": body.quantity,
                "td": body.transaction_date, "ref": body.reference_number,
                "pid": body.party_id, "rem": body.remarks, "ik": idempotency_key, "uid": user["id"]
            }
        ).scalar()
        recalculate_spec_stock(
            db, body.specification_id, body.transaction_date,
            allow_negative=(tx_type == "SALE" and body.override_negative),
            check_negative=(tx_type == "SALE")
        )
        if body.override_negative:
            _log_audit(db, user["id"], "NEGATIVE_OVERRIDE", "transaction", tx_id, {"reason": body.override_reason})

        # Large entry notification check
        thresh = Decimal(db.execute(text("SELECT setting_value FROM settings WHERE setting_key = 'large_entry_threshold_tonnes'")).scalar() or "50.000")
        if body.quantity >= thresh:
            db.execute(
                text("INSERT INTO notifications (type, message, specification_id) VALUES ('LARGE_ENTRY', :msg, :sid)"),
                {"msg": f"Large {tx_type} of {body.quantity} t recorded on {body.transaction_date}", "sid": body.specification_id}
            )

        db.commit()
        return {"TransactionID": tx_id, "status": "ACTIVE"}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/v1/transactions/purchase")
def create_purchase(
    body: TransactionCreate,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
    user: dict = Depends(require_admin)
):
    return _create_tx("PURCHASE", body, idempotency_key, db, user)

@app.post("/api/v1/transactions/sale")
def create_sale(
    body: TransactionCreate,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    db: Session = Depends(get_db),
    user: dict = Depends(require_admin)
):
    return _create_tx("SALE", body, idempotency_key, db, user)

@app.get("/api/v1/transactions")
def list_transactions(
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    category_id: Optional[int] = None,
    specification_id: Optional[int] = None,
    tx_type: Optional[str] = None,
    status: Optional[str] = None,
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user)
):
    sql = """SELECT t."TransactionID", t."SpecificationID", c.name AS category_name, s.name AS specification_name,
                    t."TransactionType", t."Quantity", t."TransactionDate", t."ReferenceNumber", t."Remarks",
                    t."TransactionStatus", u.full_name AS created_by_name, t."CreatedAt"
             FROM inventory_transactions t
             JOIN steel_specifications s ON t."SpecificationID" = s.id
             JOIN steel_categories c ON s.category_id = c.id
             JOIN users u ON t."CreatedBy" = u.id
             WHERE 1=1"""
    params = {}
    if date_from:
        sql += ' AND t."TransactionDate" >= :df'
        params["df"] = date_from
    if date_to:
        sql += ' AND t."TransactionDate" <= :dt'
        params["dt"] = date_to
    if category_id:
        sql += " AND s.category_id = :cid"
        params["cid"] = category_id
    if specification_id:
        sql += ' AND t."SpecificationID" = :sid'
        params["sid"] = specification_id
    if tx_type:
        sql += ' AND t."TransactionType" = :tt'
        params["tt"] = tx_type
    if status:
        sql += ' AND t."TransactionStatus" = :st'
        params["st"] = status
    sql += ' ORDER BY t."TransactionDate" DESC, t."TransactionID" DESC LIMIT :lim OFFSET :off'
    params["lim"] = limit
    params["off"] = (page - 1) * limit
    return [dict(r) for r in db.execute(text(sql), params).mappings().all()]

@app.patch("/api/v1/transactions/{tx_id}")
def edit_transaction(tx_id: int, body: TransactionEdit, db: Session = Depends(get_db), user: dict = Depends(require_admin)):
    tx = db.execute(text('SELECT * FROM inventory_transactions WHERE "TransactionID" = :id'), {"id": tx_id}).mappings().first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if tx["TransactionStatus"] != "ACTIVE":
        raise HTTPException(status_code=400, detail="Cannot edit a reversed transaction; restore it first")

    new_date = body.transaction_date or tx["TransactionDate"]
    _check_edit_lock(db, tx["TransactionDate"])
    _check_edit_lock(db, new_date)

    if body.override_negative and user["role"] != "ADMIN":
        raise HTTPException(status_code=403, detail="Only Administrators can override negative stock")

    old_vals = {"Quantity": str(tx["Quantity"]), "TransactionDate": str(tx["TransactionDate"]), "Remarks": tx["Remarks"]}
    new_qty = body.quantity if body.quantity is not None else tx["Quantity"]
    new_rem = body.remarks if body.remarks is not None else tx["Remarks"]
    new_ref = body.reference_number if body.reference_number is not None else tx["ReferenceNumber"]

    try:
        db.execute(
            text('UPDATE inventory_transactions SET "Quantity" = :q, "TransactionDate" = :d, "Remarks" = :r, "ReferenceNumber" = :ref WHERE "TransactionID" = :id'),
            {"q": new_qty, "d": new_date, "r": new_rem, "ref": new_ref, "id": tx_id}
        )
        db.execute(
            text("INSERT INTO transaction_edit_history (transaction_id, action, old_values, new_values, reason, changed_by) VALUES (:id, 'EDIT', CAST(:ov AS jsonb), CAST(:nv AS jsonb), :rs, :uid)"),
            {"id": tx_id, "ov": json.dumps(old_vals), "nv": json.dumps({"Quantity": str(new_qty), "TransactionDate": str(new_date), "Remarks": new_rem}), "rs": body.reason, "uid": user["id"]}
        )
        min_date = min(tx["TransactionDate"], new_date)
        recalculate_spec_stock(db, tx["SpecificationID"], min_date, allow_negative=body.override_negative, check_negative=True)
        db.commit()
        return {"status": "edited"}
    except HTTPException:
        db.rollback()
        raise

@app.post("/api/v1/transactions/{tx_id}/reverse")
def reverse_transaction(tx_id: int, body: ReasonBody, db: Session = Depends(get_db), user: dict = Depends(require_admin)):
    tx = db.execute(text('SELECT * FROM inventory_transactions WHERE "TransactionID" = :id'), {"id": tx_id}).mappings().first()
    if not tx or tx["TransactionStatus"] == "REVERSED":
        raise HTTPException(status_code=400, detail="Transaction not found or already reversed")
    _check_edit_lock(db, tx["TransactionDate"])
    try:
        db.execute(text('UPDATE inventory_transactions SET "TransactionStatus" = \'REVERSED\' WHERE "TransactionID" = :id'), {"id": tx_id})
        db.execute(
            text("INSERT INTO transaction_edit_history (transaction_id, action, old_values, new_values, reason, changed_by) VALUES (:id, 'REVERSE', CAST(:ov AS jsonb), CAST(:nv AS jsonb), :rs, :uid)"),
            {"id": tx_id, "ov": json.dumps({"TransactionStatus": "ACTIVE"}), "nv": json.dumps({"TransactionStatus": "REVERSED"}), "rs": body.reason, "uid": user["id"]}
        )
        recalculate_spec_stock(db, tx["SpecificationID"], tx["TransactionDate"], allow_negative=body.override_negative, check_negative=True)
        db.commit()
        return {"status": "reversed"}
    except HTTPException:
        db.rollback()
        raise

@app.post("/api/v1/transactions/{tx_id}/restore")
def restore_transaction(tx_id: int, body: ReasonBody, db: Session = Depends(get_db), user: dict = Depends(require_admin)):
    tx = db.execute(text('SELECT * FROM inventory_transactions WHERE "TransactionID" = :id'), {"id": tx_id}).mappings().first()
    if not tx or tx["TransactionStatus"] == "ACTIVE":
        raise HTTPException(status_code=400, detail="Transaction not found or already active")
    _check_edit_lock(db, tx["TransactionDate"])
    try:
        db.execute(text('UPDATE inventory_transactions SET "TransactionStatus" = \'ACTIVE\' WHERE "TransactionID" = :id'), {"id": tx_id})
        db.execute(
            text("INSERT INTO transaction_edit_history (transaction_id, action, old_values, new_values, reason, changed_by) VALUES (:id, 'RESTORE', CAST(:ov AS jsonb), CAST(:nv AS jsonb), :rs, :uid)"),
            {"id": tx_id, "ov": json.dumps({"TransactionStatus": "REVERSED"}), "nv": json.dumps({"TransactionStatus": "ACTIVE"}), "rs": body.reason, "uid": user["id"]}
        )
        recalculate_spec_stock(db, tx["SpecificationID"], tx["TransactionDate"], allow_negative=body.override_negative, check_negative=True)
        db.commit()
        return {"status": "restored"}
    except HTTPException:
        db.rollback()
        raise

@app.delete("/api/v1/transactions/{tx_id}")
def delete_transaction_permanently(tx_id: int, db: Session = Depends(get_db), user: dict = Depends(require_admin)):
    tx = db.execute(text('SELECT * FROM inventory_transactions WHERE "TransactionID" = :id'), {"id": tx_id}).mappings().first()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    try:
        db.execute(text("DELETE FROM transaction_edit_history WHERE transaction_id = :id"), {"id": tx_id})
        db.execute(text('DELETE FROM inventory_transactions WHERE "TransactionID" = :id'), {"id": tx_id})
        max_id = db.execute(text('SELECT COALESCE(MAX("TransactionID"), 0) FROM inventory_transactions')).scalar()
        db.execute(text(f'SELECT setval(pg_get_serial_sequence(\'inventory_transactions\', \'TransactionID\'), {max(int(max_id), 1)}, {int(max_id) > 0})'))
        recalculate_spec_stock(db, tx["SpecificationID"], tx["TransactionDate"], allow_negative=True, check_negative=False)
        db.commit()
        return {"status": "deleted"}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

# --- Stock, Adjustments, Dashboard, Ageing, Exports ---
@app.get("/api/v1/stock/daily")
def daily_stock(report_date: date = Query(..., alias="date"), db: Session = Depends(get_db), _: dict = Depends(get_current_user)):
    rows = db.execute(
        text("""SELECT ds.specification_id, ds.category_name, ds.specification_name,
                       COALESCE(
                           d.opening_stock,
                           (SELECT closing_stock FROM daily_stock_summary WHERE specification_id = ds.specification_id AND stock_date < :dt ORDER BY stock_date DESC LIMIT 1),
                           ob.quantity_tonnes, 0.000
                       ) AS opening_stock,
                       COALESCE(d.purchases, 0.000) AS purchases,
                       COALESCE(d.sales, 0.000) AS sales,
                       COALESCE(d.adjustments, 0.000) AS adjustments,
                       COALESCE(
                           d.closing_stock,
                           (SELECT closing_stock FROM daily_stock_summary WHERE specification_id = ds.specification_id AND stock_date < :dt ORDER BY stock_date DESC LIMIT 1),
                           ob.quantity_tonnes, 0.000
                       ) AS closing_stock
                FROM vw_dim_steel ds
                LEFT JOIN opening_balances ob ON ob.specification_id = ds.specification_id
                LEFT JOIN daily_stock_summary d ON d.specification_id = ds.specification_id AND d.stock_date = :dt
                WHERE ds.is_active = TRUE
                ORDER BY ds.category_name, ds.specification_name"""),
        {"dt": report_date}
    ).mappings().all()
    return [dict(r) for r in rows]

@app.get("/api/v1/stock/timeline/{spec_id}")
def spec_timeline(spec_id: int, db: Session = Depends(get_db), _: dict = Depends(get_current_user)):
    ob = db.execute(text("SELECT balance_date, quantity_tonnes FROM opening_balances WHERE specification_id = :sid"), {"sid": spec_id}).mappings().first()
    txs = db.execute(
        text("SELECT TransactionID, TransactionDate, TransactionType, Quantity, ReferenceNumber, Remarks FROM inventory_transactions WHERE SpecificationID = :sid AND TransactionStatus = 'ACTIVE' ORDER BY TransactionDate ASC, TransactionID ASC"),
        {"sid": spec_id}
    ).mappings().all()
    return {"opening_balance": dict(ob) if ob else None, "transactions": [dict(t) for t in txs]}

@app.post("/api/v1/adjustments")
def create_adjustment(body: AdjustmentCreate, db: Session = Depends(get_db), admin: dict = Depends(require_admin)):
    # Get current system stock on adjustment_date
    sys_stock = db.execute(
        text("""SELECT COALESCE(
                    (SELECT closing_stock FROM daily_stock_summary WHERE specification_id = :sid AND stock_date <= :dt ORDER BY stock_date DESC LIMIT 1),
                    (SELECT quantity_tonnes FROM opening_balances WHERE specification_id = :sid),
                    0.000
                )"""),
        {"sid": body.specification_id, "dt": body.adjustment_date}
    ).scalar()
    diff = body.physical_count - Decimal(str(sys_stock))
    try:
        tx_id = db.execute(
            text("""INSERT INTO inventory_transactions
                    ("SpecificationID", "TransactionType", "Quantity", "TransactionDate", "Remarks", "CreatedBy")
                    VALUES (:sid, 'ADJUSTMENT', :q, :dt, :rem, :uid) RETURNING "TransactionID" """),
            {"sid": body.specification_id, "q": diff, "dt": body.adjustment_date, "rem": body.reason, "uid": admin["id"]}
        ).scalar()
        recalculate_spec_stock(db, body.specification_id, body.adjustment_date, allow_negative=True, check_negative=False)
        _log_audit(db, admin["id"], "STOCK_ADJUSTMENT", "transaction", tx_id, {"diff": str(diff), "reason": body.reason})
        db.commit()
        return {"TransactionID": tx_id, "difference": float(diff)}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/v1/opening-balances/correct")
def correct_opening_balance(body: OpeningBalanceCorrect, db: Session = Depends(get_db), admin: dict = Depends(require_admin)):
    old_qty = db.execute(text("SELECT quantity_tonnes FROM opening_balances WHERE specification_id = :sid"), {"sid": body.specification_id}).scalar()
    db.execute(
        text("UPDATE opening_balances SET quantity_tonnes = :q, updated_by = :uid WHERE specification_id = :sid"),
        {"q": body.new_quantity, "uid": admin["id"], "sid": body.specification_id}
    )
    recalculate_spec_stock(db, body.specification_id, MIN_GO_LIVE_DATE, allow_negative=True, check_negative=False)
    _log_audit(db, admin["id"], "OPENING_BALANCE_CORRECTION", "opening_balance", body.specification_id, {"old": str(old_qty), "new": str(body.new_quantity), "reason": body.reason})
    db.commit()
    return {"status": "corrected"}

@app.get("/api/v1/dashboard/kpis")
def dashboard_kpis(db: Session = Depends(get_db), _: dict = Depends(get_current_user)):
    total_stock = db.execute(text("SELECT COALESCE(SUM(current_stock_tonnes), 0) FROM vw_current_stock")).scalar()
    today_p = db.execute(text('SELECT COALESCE(SUM("Quantity"), 0) FROM vw_fact_transactions WHERE "TransactionType" = \'PURCHASE\' AND "TransactionDate" = CURRENT_DATE')).scalar()
    today_s = db.execute(text('SELECT COALESCE(SUM("Quantity"), 0) FROM vw_fact_transactions WHERE "TransactionType" = \'SALE\' AND "TransactionDate" = CURRENT_DATE')).scalar()
    low_cnt = db.execute(text("SELECT COUNT(*) FROM vw_stock_health WHERE health_status = 'Low Stock'")).scalar()
    out_cnt = db.execute(text("SELECT COUNT(*) FROM vw_stock_health WHERE health_status = 'Out of Stock'")).scalar()
    active_specs = db.execute(text("SELECT COUNT(*) FROM steel_specifications WHERE is_active = TRUE")).scalar()
    by_cat = [dict(r) for r in db.execute(
        text("SELECT ds.category_name AS name, ROUND(SUM(cs.current_stock_tonnes), 3) AS stock FROM vw_current_stock cs JOIN vw_dim_steel ds ON ds.specification_id = cs.specification_id GROUP BY ds.category_name ORDER BY stock DESC")
    ).mappings().all()]
    trend = [dict(r) for r in db.execute(
        text("""SELECT "TransactionDate" AS date,
                       SUM(CASE WHEN "TransactionType"='PURCHASE' THEN "Quantity" ELSE 0 END) AS purchases,
                       SUM(CASE WHEN "TransactionType"='SALE' THEN "Quantity" ELSE 0 END) AS sales
                FROM vw_fact_transactions GROUP BY "TransactionDate" ORDER BY "TransactionDate" ASC LIMIT 30""")
    ).mappings().all()]
    return {
        "total_stock": float(total_stock),
        "today_purchases": float(today_p),
        "today_sales": float(today_s),
        "low_stock_count": low_cnt,
        "out_of_stock_count": out_cnt,
        "active_specs": active_specs,
        "by_category": by_cat,
        "trend": trend
    }

@app.get("/api/v1/ageing")
def stock_ageing(db: Session = Depends(get_db), _: dict = Depends(get_current_user)):
    rows = db.execute(
        text("""SELECT ds.category_name, ds.specification_name, cs.current_stock_tonnes,
                       a.last_purchase_date, a.last_sale_date, a.days_since_last_sale
                FROM vw_ageing a
                JOIN vw_dim_steel ds ON ds.specification_id = a.specification_id
                JOIN vw_current_stock cs ON cs.specification_id = a.specification_id
                ORDER BY a.days_since_last_sale DESC""")
    ).mappings().all()
    return [dict(r) for r in rows]

@app.get("/api/v1/suppliers")
def list_suppliers(db: Session = Depends(get_db), _: dict = Depends(get_current_user)):
    return [dict(r) for r in db.execute(text("SELECT * FROM suppliers ORDER BY name")).mappings().all()]

@app.post("/api/v1/suppliers")
def create_supplier(body: PartyCreate, db: Session = Depends(get_db), _: dict = Depends(get_current_user)):
    res = db.execute(text("INSERT INTO suppliers (name, phone) VALUES (:n, :p)"), {"n": body.name, "p": body.phone})
    db.commit()
    return {"id": res.lastrowid, "name": body.name}

@app.get("/api/v1/customers")
def list_customers(db: Session = Depends(get_db), _: dict = Depends(get_current_user)):
    return [dict(r) for r in db.execute(text("SELECT * FROM customers ORDER BY name")).mappings().all()]

@app.post("/api/v1/customers")
def create_customer(body: PartyCreate, db: Session = Depends(get_db), _: dict = Depends(get_current_user)):
    res = db.execute(text("INSERT INTO customers (name, phone) VALUES (:n, :p)"), {"n": body.name, "p": body.phone})
    db.commit()
    return {"id": res.lastrowid, "name": body.name}

@app.get("/api/v1/notifications")
def list_notifications(db: Session = Depends(get_db), _: dict = Depends(get_current_user)):
    return [dict(r) for r in db.execute(text("SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50")).mappings().all()]

@app.get("/api/v1/settings")
def get_settings(db: Session = Depends(get_db), _: dict = Depends(require_admin)):
    rows = db.execute(text("SELECT setting_key, setting_value FROM settings")).mappings().all()
    return {r["setting_key"]: r["setting_value"] for r in rows}

@app.put("/api/v1/settings")
def update_settings(body: SettingsUpdate, db: Session = Depends(get_db), admin: dict = Depends(require_admin)):
    if body.edit_lock_date is not None:
        db.execute(text("UPDATE settings SET setting_value = :v WHERE setting_key = 'edit_lock_date'"), {"v": body.edit_lock_date})
    if body.large_entry_threshold_tonnes is not None:
        db.execute(text("UPDATE settings SET setting_value = :v WHERE setting_key = 'large_entry_threshold_tonnes'"), {"v": body.large_entry_threshold_tonnes})
    _log_audit(db, admin["id"], "UPDATE_SETTINGS", "settings", "global", body.model_dump())
    db.commit()
    return {"status": "updated"}

@app.get("/api/v1/audit-logs")
def list_audit_logs(db: Session = Depends(get_db), _: dict = Depends(require_admin)):
    return [dict(r) for r in db.execute(text("SELECT a.*, u.username FROM audit_logs a LEFT JOIN users u ON a.user_id = u.id ORDER BY a.created_at DESC LIMIT 100")).mappings().all()]

@app.get("/api/v1/reports/period-summary")
def period_summary(
    date_from: date = Query(...),
    date_to: date = Query(...),
    category_id: Optional[int] = None,
    specification_id: Optional[int] = None,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user)
):
    sql = """SELECT ds.specification_id, ds.category_name, ds.specification_name,
                    COALESCE(
                        (SELECT opening_stock FROM daily_stock_summary WHERE specification_id = ds.specification_id AND stock_date = :df LIMIT 1),
                        (SELECT closing_stock FROM daily_stock_summary WHERE specification_id = ds.specification_id AND stock_date < :df ORDER BY stock_date DESC LIMIT 1),
                        ob.quantity_tonnes, 0.000
                    ) AS opening_stock,
                    COALESCE(SUM(CASE WHEN t."TransactionType" = 'PURCHASE' THEN t."Quantity" ELSE 0 END), 0.000) AS total_purchases,
                    COALESCE(SUM(CASE WHEN t."TransactionType" = 'SALE' THEN t."Quantity" ELSE 0 END), 0.000) AS total_sales,
                    COALESCE(SUM(CASE WHEN t."TransactionType" = 'ADJUSTMENT' THEN t."Quantity" ELSE 0 END), 0.000) AS total_adjustments,
                    COALESCE(
                        (SELECT closing_stock FROM daily_stock_summary WHERE specification_id = ds.specification_id AND stock_date <= :dt ORDER BY stock_date DESC LIMIT 1),
                        ob.quantity_tonnes, 0.000
                    ) AS closing_stock
             FROM vw_dim_steel ds
             LEFT JOIN opening_balances ob ON ob.specification_id = ds.specification_id
             LEFT JOIN inventory_transactions t ON t."SpecificationID" = ds.specification_id
               AND t."TransactionStatus" = 'ACTIVE'
               AND t."TransactionDate" BETWEEN :df AND :dt
             WHERE ds.is_active = TRUE"""
    params = {"df": date_from, "dt": date_to}
    if category_id:
        sql += " AND ds.category_id = :cid"
        params["cid"] = category_id
    if specification_id:
        sql += " AND ds.specification_id = :sid"
        params["sid"] = specification_id
    sql += " GROUP BY ds.specification_id, ds.category_name, ds.specification_name, ob.quantity_tonnes ORDER BY ds.category_name, ds.specification_name"
    return [dict(r) for r in db.execute(text(sql), params).mappings().all()]

@app.get("/api/v1/reports/export")
def export_report(
    format: str = Query("xlsx", pattern="^(xlsx|pdf)$"),
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    db: Session = Depends(get_db),
    _: dict = Depends(get_current_user)
):
    if date_from and date_to and format == "xlsx":
        import openpyxl
        rows = db.execute(
            text("""SELECT ds.category_name, ds.specification_name,
                           COALESCE(
                               (SELECT opening_stock FROM daily_stock_summary WHERE specification_id = ds.specification_id AND stock_date = :df LIMIT 1),
                               (SELECT closing_stock FROM daily_stock_summary WHERE specification_id = ds.specification_id AND stock_date < :df ORDER BY stock_date DESC LIMIT 1),
                               ob.quantity_tonnes, 0.000
                           ) AS opening_stock,
                           COALESCE(SUM(CASE WHEN t."TransactionType" = 'PURCHASE' THEN t."Quantity" ELSE 0 END), 0.000) AS total_purchases,
                           COALESCE(SUM(CASE WHEN t."TransactionType" = 'SALE' THEN t."Quantity" ELSE 0 END), 0.000) AS total_sales,
                           COALESCE(SUM(CASE WHEN t."TransactionType" = 'ADJUSTMENT' THEN t."Quantity" ELSE 0 END), 0.000) AS total_adjustments,
                           COALESCE(
                               (SELECT closing_stock FROM daily_stock_summary WHERE specification_id = ds.specification_id AND stock_date <= :dt ORDER BY stock_date DESC LIMIT 1),
                               ob.quantity_tonnes, 0.000
                           ) AS closing_stock
                    FROM vw_dim_steel ds
                    LEFT JOIN opening_balances ob ON ob.specification_id = ds.specification_id
                    LEFT JOIN inventory_transactions t ON t."SpecificationID" = ds.specification_id
                      AND t."TransactionStatus" = 'ACTIVE'
                      AND t."TransactionDate" BETWEEN :df AND :dt
                    WHERE ds.is_active = TRUE
                    GROUP BY ds.specification_id, ds.category_name, ds.specification_name, ob.quantity_tonnes
                    ORDER BY ds.category_name, ds.specification_name"""),
            {"df": date_from, "dt": date_to}
        ).mappings().all()
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = f"{date_from} to {date_to}"
        ws.append(["Category", "Specification", f"Opening ({date_from})", "Purchases", "Sales", "Adjustments", f"Closing ({date_to})"])
        for r in rows:
            ws.append([r["category_name"], r["specification_name"], float(r["opening_stock"]), float(r["total_purchases"]), float(r["total_sales"]), float(r["total_adjustments"]), float(r["closing_stock"])])
        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": f"attachment; filename=steel_report_{date_from}_to_{date_to}.xlsx"})
    rows = db.execute(
        text("SELECT ds.category_name, ds.specification_name, cs.current_stock_tonnes, ds.min_stock_tonnes FROM vw_current_stock cs JOIN vw_dim_steel ds ON ds.specification_id = cs.specification_id ORDER BY ds.category_name, ds.specification_name")
    ).mappings().all()

    if format == "xlsx":
        import openpyxl
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Current Stock"
        ws.append(["Category", "Specification", "Current Stock (t)", "Min Stock (t)"])
        for r in rows:
            ws.append([r["category_name"], r["specification_name"], float(r["current_stock_tonnes"]), float(r["min_stock_tonnes"])])
        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": "attachment; filename=steel_stock_report.xlsx"})
    else:
        from reportlab.lib.pagesizes import letter
        from reportlab.pdfgen import canvas
        buf = io.BytesIO()
        c = canvas.Canvas(buf, pagesize=letter)
        c.setFont("Helvetica-Bold", 14)
        c.drawString(40, 750, "Steel Inventory - Current Stock Report")
        c.setFont("Helvetica", 10)
        y = 720
        for r in rows[:45]:
            c.drawString(40, y, f"{r['category_name']} | {r['specification_name']} : {r['current_stock_tonnes']} t")
            y -= 14
        c.save()
        buf.seek(0)
        return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": "attachment; filename=steel_stock_report.pdf"})
