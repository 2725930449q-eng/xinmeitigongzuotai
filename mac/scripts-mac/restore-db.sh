#!/usr/bin/env bash
# 从 Windows 导出的 pg_dump 文件恢复数据
# 用法：bash scripts-mac/restore-db.sh /path/to/liangce_workbench.dump
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DUMP_FILE="${1:-}"

[ -z "$DUMP_FILE" ] && { echo "用法：bash scripts-mac/restore-db.sh <dump文件>"; exit 1; }
[ -f "$DUMP_FILE" ] || { echo "找不到文件：$DUMP_FILE"; exit 1; }

DB_NAME="liangce_workbench"
DB_USER="liangce"

echo "准备重建数据库 $DB_NAME …"
psql -h 127.0.0.1 -d postgres -c "DROP DATABASE IF EXISTS $DB_NAME" >/dev/null
psql -h 127.0.0.1 -d postgres -c "CREATE DATABASE $DB_NAME OWNER $DB_USER" >/dev/null

echo "恢复中（可能需要几十秒）…"
pg_restore -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" --no-owner --no-privileges "$DUMP_FILE" || {
  echo "pg_restore 有报错，但数据通常已导入；继续检查"
}

echo "完成。检查表数量："
psql -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"
