# Phase 2 Local Verification Checklist

1. **MySQL Setup:**
   - Run `mysql -u root -p < database/schema.sql`
   - Run `mysql -u root -p < database/views.sql`
2. **Backend Setup:**
   - Copy `backend/.env.example` to `backend/.env` and set `DB_PASSWORD` to your MySQL `root` password.
   - `cd backend` -> `pip install -r requirements.txt`
   - `python migrate_excel.py --load` (loads 100 specs & 5 Dec opening balances)
   - `python create_admin.py` (creates your Admin login)
   - `uvicorn app.main:app --reload --port 8000`
3. **Frontend Setup:**
   - `cd frontend` -> `npm install` -> `npm run dev`
   - Open `http://localhost:5173` and sign in.
4. **End-to-End Test:**
   - Record a Purchase on `2026-12-06` -> verify stock increases in Inventory.
   - Record a Sale exceeding stock -> verify negative-stock block works.
   - Open Power BI Desktop -> **Refresh** -> verify KPIs match the website.
