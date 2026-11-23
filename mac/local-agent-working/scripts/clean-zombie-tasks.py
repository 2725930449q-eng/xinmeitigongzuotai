"""清理本地队列里卡在 running 的僵尸任务（浏览器被关闭后残留）。"""
import sqlite3
from pathlib import Path

db = Path(__file__).resolve().parent.parent / "tasks.db"
conn = sqlite3.connect(str(db))

rows = conn.execute("select id, platform, started_at from tasks where status='running'").fetchall()
print(f"发现 {len(rows)} 条 running 任务")
for r in rows:
    print("  ", r)

conn.execute(
    "update tasks set status='failed', error=? where status='running'",
    ("浏览器已关闭，任务中断（僵尸清理）",),
)
conn.commit()
print("已清理", conn.total_changes, "条")
conn.close()
