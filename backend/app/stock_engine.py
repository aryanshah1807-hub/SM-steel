from datetime import date, timedelta
from decimal import Decimal
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

MIN_GO_LIVE_DATE = date(2026, 12, 6)

def recalculate_spec_stock(
    db: Session,
    spec_id: int,
    from_date: date,
    allow_negative: bool = False,
    check_negative: bool = True
):
    """
    Recalculates daily_stock_summary for `spec_id` from `from_date` through MAX(TransactionDate, today).
    Uses SELECT ... FOR UPDATE on opening_balances to serialize concurrent writes per specification.
    """
    ob_row = db.execute(
        text("SELECT quantity_tonnes, balance_date FROM opening_balances WHERE specification_id = :sid FOR UPDATE"),
        {"sid": spec_id}
    ).mappings().first()

    if not ob_row:
        raise HTTPException(status_code=404, detail=f"Opening balance not found for specification {spec_id}")

    base_opening = Decimal(str(ob_row["quantity_tonnes"]))

    # Find the max date to recalculate up to
    max_tx_date = db.execute(
        text('SELECT MAX("TransactionDate") FROM inventory_transactions WHERE "SpecificationID" = :sid AND "TransactionStatus" = \'ACTIVE\''),
        {"sid": spec_id}
    ).scalar()

    end_date = max(from_date, max_tx_date) if max_tx_date else from_date

    # Get opening stock for `from_date`
    prev_day = from_date - timedelta(days=1)
    if prev_day <= date(2026, 12, 5):
        running_opening = base_opening
    else:
        prev_row = db.execute(
            text("""SELECT closing_stock FROM daily_stock_summary
                    WHERE specification_id = :sid AND stock_date < :fdate
                    ORDER BY stock_date DESC LIMIT 1"""),
            {"sid": spec_id, "fdate": from_date}
        ).scalar()
        running_opening = Decimal(str(prev_row)) if prev_row is not None else base_opening

    # Fetch all active transactions from `from_date` onward grouped by date
    tx_rows = db.execute(
        text("""SELECT "TransactionDate",
                       SUM(CASE WHEN "TransactionType" = 'PURCHASE' THEN "Quantity" ELSE 0 END) AS purchases,
                       SUM(CASE WHEN "TransactionType" = 'SALE' THEN "Quantity" ELSE 0 END) AS sales,
                       SUM(CASE WHEN "TransactionType" = 'ADJUSTMENT' THEN "Quantity" ELSE 0 END) AS adjustments
                FROM inventory_transactions
                WHERE "SpecificationID" = :sid AND "TransactionStatus" = 'ACTIVE' AND "TransactionDate" >= :fdate
                GROUP BY "TransactionDate"
                ORDER BY "TransactionDate" ASC"""),
        {"sid": spec_id, "fdate": from_date}
    ).mappings().all()

    tx_by_date = {r["TransactionDate"]: r for r in tx_rows}

    # Delete existing summary rows from `from_date` onward to rebuild cleanly
    db.execute(
        text("DELETE FROM daily_stock_summary WHERE specification_id = :sid AND stock_date >= :fdate"),
        {"sid": spec_id, "fdate": from_date}
    )

    curr = from_date
    while curr <= end_date:
        day_tx = tx_by_date.get(curr)
        p = Decimal(str(day_tx["purchases"])) if day_tx else Decimal("0.000")
        s = Decimal(str(day_tx["sales"])) if day_tx else Decimal("0.000")
        a = Decimal(str(day_tx["adjustments"])) if day_tx else Decimal("0.000")
        closing = running_opening + p - s + a

        if check_negative and not allow_negative and closing < Decimal("0.000"):
            raise HTTPException(
                status_code=409,
                detail={
                    "message": f"Operation blocked: stock would become negative ({closing:.3f} t) on {curr.isoformat()}.",
                    "date": curr.isoformat(),
                    "projected_stock": float(closing)
                }
            )

        db.execute(
            text("""INSERT INTO daily_stock_summary
                    (specification_id, stock_date, opening_stock, purchases, sales, adjustments, closing_stock)
                    VALUES (:sid, :sdate, :op, :p, :s, :a, :cl)"""),
            {
                "sid": spec_id,
                "sdate": curr,
                "op": running_opening,
                "p": p,
                "s": s,
                "a": a,
                "cl": closing
            }
        )
        running_opening = closing
        curr += timedelta(days=1)
