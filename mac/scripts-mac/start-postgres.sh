#!/usr/bin/env bash
# 启动本机随包 PostgreSQL（这台机器没有 brew / 系统 PostgreSQL，
# 使用 .runtime/pg 下的 PostgreSQL 17 二进制 + local-workbench/data/postgres 数据目录）
# 用法：bash scripts-mac/start-postgres.sh
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT/local-workbench/.env.local"

PG_BIN="$ROOT/.runtime/pg/bin"
# 端口跟随 DATABASE_URL，便于同机多实例或 5432 被占用时换端口
DB_PORT="$(sed -n 's#^DATABASE_URL=postgresql://[^@]*@[^:]*:\([0-9]*\)/.*#\1#p' "$ENV_FILE" 2>/dev/null | head -1)"
DB_PORT="${DB_PORT:-${WB_PG_PORT:-5432}}"
PG_DATA="$ROOT/local-workbench/data/postgres"

# .env.local 里显式配置优先
if [ -f "$ENV_FILE" ]; then
  v="$(grep -E '^LOCAL_PG_BIN=' "$ENV_FILE" | head -1 | cut -d= -f2-)"; [ -n "$v" ] && PG_BIN="$v"
  v="$(grep -E '^LOCAL_PG_DATA=' "$ENV_FILE" | head -1 | cut -d= -f2-)"; [ -n "$v" ] && PG_DATA="$v"
fi

if [ ! -x "$PG_BIN/pg_ctl" ]; then
  echo "找不到 PostgreSQL 运行时：$PG_BIN/pg_ctl"
  exit 1
fi
if [ ! -f "$PG_DATA/PG_VERSION" ]; then
  echo "找不到数据库数据目录：$PG_DATA"
  exit 1
fi

# 用 pg_ctl status 判断，不依赖 lsof（launcher 的 PATH 里没有 /usr/sbin）
pg_up() {
  "$PG_BIN/pg_ctl" -D "$PG_DATA" status >/dev/null 2>&1
}

if pg_up; then
  echo "· PostgreSQL 已在运行（127.0.0.1:${DB_PORT}）"
  exit 0
fi

LOG="$ROOT/local-workbench/logs/postgres.log"
mkdir -p "$(dirname "$LOG")"
# setsid：数据库独立成新会话，避免启动器退出时被连带结束
if [ -x /usr/bin/perl ]; then
  /usr/bin/perl -e 'use POSIX qw(setsid); setsid(); exec @ARGV; exit 1' \
    "$PG_BIN/pg_ctl" -D "$PG_DATA" -l "$LOG" -o "-h 127.0.0.1 -p $DB_PORT" -w -t 30 start >/dev/null 2>&1
else
  "$PG_BIN/pg_ctl" -D "$PG_DATA" -l "$LOG" -o "-h 127.0.0.1 -p $DB_PORT" -w -t 30 start >/dev/null 2>&1
fi

for _ in $(seq 1 30); do
  if pg_up; then
    echo "· PostgreSQL 已启动（127.0.0.1:${DB_PORT}）"
    exit 0
  fi
  sleep 1
done

echo "PostgreSQL 启动失败，查看日志：$LOG"
exit 1
