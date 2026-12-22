import zipfile
import xml.etree.ElementTree as ET
import re
import csv
import os
import sys
import argparse

XLSX_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "3.SM STEELS STK.xlsx")
REPORT_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "migration_validation_report.csv")

NS = {
    'main': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
    'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
}

CATEGORY_HEADERS = {"CHEQUERED COIL", "PLATE BQ516GR70", "PLATE E350BR", "PLATE HSM", "PM PLATE", "PLATE IMPORT"}

def col_to_idx(col_str):
    idx = 0
    for c in col_str:
        idx = idx * 26 + (ord(c.upper()) - ord('A') + 1)
    return idx - 1

def parse_cell_ref(ref):
    m = re.match(r"([A-Za-z]+)(\d+)", ref)
    if not m:
        return None, None
    return col_to_idx(m.group(1)), int(m.group(2))

def is_num(val):
    if val is None or str(val).strip() == '':
        return False
    try:
        float(val)
        return True
    except:
        return False

def clean_spec_name(raw, cat):
    s = re.sub(r'\s+', ' ', raw).strip()
    if cat == 'CHEQUERED COIL':
        return s
    s = re.sub(r'\s*-?\s*\b7208\d{4}\b', '', s)
    s = re.sub(r'\s*\([^)]*\)', '', s)
    s = re.sub(r'\s*-\s*(516/70|E350BR|BQ516GR70|IS2062|E250BR|HSM)\b', '', s, flags=re.IGNORECASE)
    s = re.sub(r'\s*-\s*$', '', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s

def extract_from_excel():
    with zipfile.ZipFile(XLSX_PATH, 'r') as z:
        shared_strings = []
        if 'xl/sharedStrings.xml' in z.namelist():
            root = ET.fromstring(z.read('xl/sharedStrings.xml'))
            for si in root.findall('main:si', NS):
                texts = [t.text or '' for t in si.iter('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t')]
                shared_strings.append(''.join(texts))

        wb_root = ET.fromstring(z.read('xl/workbook.xml'))
        rels_root = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
        rel_map = {rel.attrib['Id']: rel.attrib['Target'] for rel in rels_root}
        s2_target = None
        for sh in wb_root.findall('.//main:sheet', NS):
            if sh.attrib['name'] == 'Sheet2':
                rid = sh.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']
                s2_target = 'xl/' + rel_map[rid].lstrip('/')
                break

        root = ET.fromstring(z.read(s2_target))
        rows = {}
        for row_el in root.findall('.//main:row', NS):
            r_idx = int(row_el.attrib['r'])
            row_data = {}
            for c_el in row_el.findall('main:c', NS):
                ref = c_el.attrib.get('r', '')
                c_idx, _ = parse_cell_ref(ref)
                if c_idx is None:
                    continue
                t = c_el.attrib.get('t', '')
                v_el = c_el.find('main:v', NS)
                val = v_el.text if v_el is not None else None
                if t == 's' and val is not None:
                    val = shared_strings[int(val)]
                row_data[c_idx] = val
            rows[r_idx] = row_data

    curr_cat = "CHEQUERED COIL"
    items = []
    for r in sorted(rows.keys()):
        if r < 7:
            continue
        raw_name = rows[r].get(0)
        if not raw_name or str(raw_name).strip() == '':
            continue
        name_str = re.sub(r'\s+', ' ', str(raw_name)).strip()
        if name_str.upper() in ('TOTAL', 'GRAND TOTAL'):
            continue
        if name_str.upper() in CATEGORY_HEADERS:
            curr_cat = name_str.upper()
            continue

        dec5_close_raw = rows[r].get(128)
        dec5_close = round(float(dec5_close_raw), 3) if is_num(dec5_close_raw) else 0.000
        cleaned = clean_spec_name(name_str, curr_cat)
        flag = "NEGATIVE_CLOSING" if dec5_close < 0 else "OK"
        items.append({
            "category": curr_cat,
            "raw_name": name_str,
            "cleaned_name": cleaned,
            "dec5_closing": dec5_close,
            "flag": flag
        })
    return items

def write_report(items):
    with open(REPORT_PATH, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=["category", "raw_name", "cleaned_name", "dec5_closing", "flag"])
        writer.writeheader()
        writer.writerows(items)
    print(f"Validation report written to {REPORT_PATH} ({len(items)} specifications).")

def load_to_postgres(items):
    import psycopg2
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
    conn = psycopg2.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", 5432)),
        user=os.getenv("DB_USER", "postgres"),
        password=os.getenv("DB_PASSWORD", ""),
        dbname=os.getenv("DB_NAME", "steel_inventory")
    )
    try:
        with conn.cursor() as cur:
            cat_ids = {}
            for item in items:
                cat = item["category"]
                if cat not in cat_ids:
                    cur.execute("INSERT INTO steel_categories (name) VALUES (%s) ON CONFLICT (name) DO NOTHING", (cat,))
                    cur.execute("SELECT id FROM steel_categories WHERE name = %s", (cat,))
                    cat_ids[cat] = cur.fetchone()[0]
                cid = cat_ids[cat]
                cur.execute(
                    "INSERT INTO steel_specifications (category_id, name, legacy_name) VALUES (%s, %s, %s) ON CONFLICT (category_id, name) DO NOTHING",
                    (cid, item["cleaned_name"], item["raw_name"])
                )
                cur.execute("SELECT id FROM steel_specifications WHERE category_id = %s AND name = %s", (cid, item["cleaned_name"]))
                sid = cur.fetchone()[0]
                cur.execute(
                    """INSERT INTO opening_balances (specification_id, godown_id, balance_date, quantity_tonnes)
                       VALUES (%s, 1, '2026-12-05', %s)
                       ON CONFLICT (specification_id) DO UPDATE SET quantity_tonnes = EXCLUDED.quantity_tonnes""",
                    (sid, item["dec5_closing"])
                )
        conn.commit()
        print(f"Successfully loaded {len(items)} specifications and 5 Dec opening balances into PostgreSQL.")
    except Exception as e:
        conn.rollback()
        print("Error loading into PostgreSQL:", e)
        sys.exit(1)
    finally:
        conn.close()

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--load", action="store_true", help="Load data into PostgreSQL after generating report")
    args = parser.parse_args()
    items = extract_from_excel()
    write_report(items)
    if args.load:
        load_to_postgres(items)
