"""
本地任务存储层（sqlite）
任务状态机：pending -> running -> success / failed / waiting_login
幂等：同一 cloud_id（云端任务号）只入队一次，running/success 不重复执行。
"""
import sqlite3
import uuid
import json
import time
from contextlib import contextmanager
from pathlib import Path

DB_PATH = Path(__file__).parent.parent / "tasks.db"

# 状态常量
PENDING = "pending"          # 待执行
RUNNING = "running"          # 执行中
SUCCESS = "success"          # 成功
FAILED = "failed"            # 失败（可重试）
WAITING_LOGIN = "waiting_login"  # 登录态失效，待扫码

FINAL_STATES = (SUCCESS, FAILED, WAITING_LOGIN)

_SCHEMA = """
CREATE TABLE IF NOT EXISTS tasks (
    id            TEXT PRIMARY KEY,
    cloud_id      TEXT,                      -- 云端任务号，对接后用于幂等；本地手动任务为空
    platform      TEXT NOT NULL,             -- douyin / sph
    video_path    TEXT NOT NULL,
    title         TEXT DEFAULT '',
    description   TEXT DEFAULT '',
    tags          TEXT DEFAULT '[]',
    private       INTEGER DEFAULT 1,
    scheduled_at  TEXT,                      -- 'YYYY-MM-DD HH:MM'，空=立即
    status        TEXT NOT NULL DEFAULT 'pending',
    result        TEXT DEFAULT '{}',         -- 执行结果 JSON（标题/链接等）
    error         TEXT DEFAULT '',
    retry_count   INTEGER DEFAULT 0,
    source        TEXT DEFAULT 'local',      -- local / cloud
    account_id    TEXT,                      -- 账号档案 id（云端任务）
    profile_dir   TEXT,                      -- 该账号该平台独立的浏览器 profile 目录
    drill         INTEGER DEFAULT 0,         -- 1=演练，走完流程但不点发布
    created_at    REAL NOT NULL,
    started_at    REAL,
    finished_at   REAL
);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_cloud ON tasks(cloud_id);
"""

# 老库补列：SQLite 不支持 IF NOT EXISTS 加列，用 PRAGMA 判断后再加。
_MIGRATIONS = [
    ("account_id", "TEXT"),
    ("profile_dir", "TEXT"),
    ("drill", "INTEGER DEFAULT 0"),
]


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def _session():
    """SQLite 会话：事务语义与 with sqlite3.connect 一致，结束时确保关闭连接。"""
    conn = _connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    with _session() as conn:
        conn.executescript(_SCHEMA)
        existing = {row["name"] for row in conn.execute("PRAGMA table_info(tasks)")}
        for column, decl in _MIGRATIONS:
            if column not in existing:
                conn.execute(f"ALTER TABLE tasks ADD COLUMN {column} {decl}")


def find_by_cloud_id(cloud_id: str):
    """按云端任务号查本地记录，用于入队去重。"""
    if not cloud_id:
        return None
    conn = _connect()
    row = conn.execute("select * from tasks where cloud_id = ? order by created_at desc limit 1",
                       (cloud_id,)).fetchone()
    return dict(row) if row else None


def reset_running_on_startup() -> int:
    """代理启动时清理上次异常退出留下的 running 记录。"""
    conn = _connect()
    cur = conn.execute(
        "update tasks set status='failed', error=? where status='running'",
        ("代理重启，任务被中断（已自动转失败，可点重试）",),
    )
    conn.commit()
    return cur.rowcount


def add_task(platform: str, video_path: str, title: str = "", description: str = "",
             tags: list = None, private: bool = True, scheduled_at: str = None,
             cloud_id: str = None, source: str = "local",
             account_id: str = None, profile_dir: str = None,
             drill: bool = False) -> str:
    """入队一个任务。cloud_id 已存在且未终态/已成功则不重复入队，返回已有任务 id。"""
    tags = tags or []
    init_db()
    with _session() as conn:
        if cloud_id:
            row = conn.execute(
                "SELECT id, status FROM tasks WHERE cloud_id = ? ORDER BY created_at DESC",
                (cloud_id,),
            ).fetchone()
            if row and row["status"] in (PENDING, RUNNING, SUCCESS):
                return row["id"]

        task_id = uuid.uuid4().hex[:12]
        now = time.time()
        conn.execute(
            """INSERT INTO tasks
               (id, cloud_id, platform, video_path, title, description, tags, private,
                scheduled_at, status, source, account_id, profile_dir, drill, created_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (task_id, cloud_id, platform, video_path, title, description,
             json.dumps(tags, ensure_ascii=False), 1 if private else 0,
             scheduled_at, PENDING, source, account_id, profile_dir,
             1 if drill else 0, now),
        )
        return task_id


def claim_next() -> dict | None:
    """取一条 pending 任务并置 running（事务内完成，防并发重复领取）。"""
    init_db()
    with _session() as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(
            "SELECT * FROM tasks WHERE status = ? ORDER BY created_at ASC LIMIT 1",
            (PENDING,),
        ).fetchone()
        if not row:
            conn.rollback()
            return None
        conn.execute(
            "UPDATE tasks SET status = ?, started_at = ? WHERE id = ?",
            (RUNNING, time.time(), row["id"]),
        )
        conn.commit()
        return dict(row)


def mark_success(task_id: str, result: dict = None):
    with _session() as conn:
        conn.execute(
            """UPDATE tasks SET status = ?, result = ?, finished_at = ? WHERE id = ?""",
            (SUCCESS, json.dumps(result or {}, ensure_ascii=False), time.time(), task_id),
        )


def requeue(task_id: str, reason: str = ""):
    """临时故障：放回待执行，让代理稍后自动重跑。"""
    with _session() as conn:
        conn.execute(
            """UPDATE tasks SET status = ?, error = ?, started_at = NULL,
               retry_count = retry_count + 1 WHERE id = ?""",
            (PENDING, reason[:500], task_id),
        )


def mark_failed(task_id: str, error: str, waiting_login: bool = False):
    status = WAITING_LOGIN if waiting_login else FAILED
    with _session() as conn:
        conn.execute(
            """UPDATE tasks SET status = ?, error = ?, finished_at = ?,
               retry_count = retry_count + 1 WHERE id = ?""",
            (status, str(error)[:500], time.time(), task_id),
        )


def list_tasks(limit: int = 30) -> list:
    init_db()
    with _session() as conn:
        rows = conn.execute(
            "SELECT * FROM tasks ORDER BY created_at DESC LIMIT ?", (limit,)
        ).fetchall()
    return [dict(r) for r in rows]


def pending_count() -> int:
    init_db()
    with _session() as conn:
        return conn.execute("SELECT COUNT(*) c FROM tasks WHERE status = ?", (PENDING,)).fetchone()["c"]
