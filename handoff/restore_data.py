"""Put the saved demo data (project, 16 certified tasks, 33 fixture runs) into backend/data.

Run once, before starting the API:  python handoff/restore_data.py
It never overwrites an existing database. Without it, the app starts empty and
"Load demo workspace" regenerates the tasks (but not the runs).
"""
import shutil
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SAVED = ROOT / "handoff" / "data"
DATA = ROOT / "backend" / "data"
COLUMNS = [("repositories", "local_path"), ("tasks", "reference_dir"), ("tasks", "hidden_tests_dir")]

if (DATA / "breadcrumb.db").exists():
    sys.exit(f"{DATA / 'breadcrumb.db'} already exists. Nothing was changed.")
DATA.mkdir(parents=True, exist_ok=True)
shutil.copytree(SAVED / "hidden", DATA / "hidden", dirs_exist_ok=True)
tmp = DATA / "restoring.db"
shutil.copyfile(SAVED / "breadcrumb.db", tmp)
con = sqlite3.connect(tmp)
for table, col in COLUMNS:
    con.execute(f"update {table} set {col} = replace({col}, '__ROOT__', ?)", (ROOT.as_posix(),))
con.commit()
con.close()
tmp.rename(DATA / "breadcrumb.db")
print("Demo data restored to", DATA)
