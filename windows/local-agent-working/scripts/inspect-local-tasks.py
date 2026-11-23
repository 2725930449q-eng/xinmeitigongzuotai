import sqlite3
import sys
from pathlib import Path

db = Path(__file__).resolve().parent.parent / "tasks.db"
conn = sqlite3.connect(str(db))
conn.row_factory = sqlite3.Row

print("--- 未完成任务 ---")
rows = conn.execute(
    "select id, platform, status, cloud_id, substr(coalesce(title, description),1,24) as t, "
    "datetime(started_at,'unixepoch','localtime') as started "
    "from tasks where status in ('pending','running') order by created_at"
).fetchall()
if not rows:
    print("（无）")
for r in rows:
    print(dict(r))

print("--- 各状态数量 ---")
for r in conn.execute("select status, count(*) as n from tasks group by status").fetchall():
    print(dict(r))

print("--- 最近 5 条 ---")
for r in conn.execute(
    "select id, platform, status, substr(coalesce(title, description),1,20) as t, "
    "datetime(created_at,'unixepoch','localtime') as created from tasks order by created_at desc limit 5"
).fetchall():
    print(dict(r))
