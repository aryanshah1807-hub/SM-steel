import os
import sys
import getpass
import pymysql
from passlib.context import CryptContext
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

def main():
    username = input("Admin username [admin]: ").strip() or "admin"
    full_name = input("Admin full name [System Admin]: ").strip() or "System Admin"
    password = getpass.getpass("Admin password: ").strip()
    if not password:
        print("Password cannot be empty.")
        sys.exit(1)

    pw_hash = pwd_context.hash(password)
    conn = pymysql.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", 3306)),
        user=os.getenv("DB_USER", "root"),
        password=os.getenv("DB_PASSWORD", ""),
        database=os.getenv("DB_NAME", "steel_inventory")
    )
    try:
        with conn.cursor() as cur:
            cur.execute(
                """INSERT INTO users (username, password_hash, full_name, role_id, is_active)
                   VALUES (%s, %s, %s, 1, TRUE)
                   ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), full_name = VALUES(full_name), role_id = 1, is_active = TRUE""",
                (username, pw_hash, full_name)
            )
        conn.commit()
        print(f"Admin user '{username}' created/updated successfully.")
    finally:
        conn.close()

if __name__ == "__main__":
    main()
