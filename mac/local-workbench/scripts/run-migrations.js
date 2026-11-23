#!/usr/bin/env node
'use strict';

/**
 * 数据库迁移执行器。
 *
 * 用途：
 *   1. 新电脑首次启动时自动建表（不依赖手工 SQL）
 *   2. 升级时只执行新增的迁移，老库不受影响
 *
 * 规则（重要）：
 *   - 迁移文件必须可重复执行（IF NOT EXISTS / 重复忽略）
 *   - 只允许「加法」：加表、加字段、加索引
 *   - 不允许删表、删字段、改字段类型，否则旧版本无法共存
 */

const fs = require('node:fs');
const path = require('node:path');

function log(message) {
  process.stdout.write(`[migrate] ${message}\n`);
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    log('未配置 DATABASE_URL，跳过迁移');
    return { applied: [], skipped: true };
  }

  const migrationsDir = path.join(__dirname, '..', 'server', 'database', 'migrations');
  if (!fs.existsSync(migrationsDir)) {
    log('没有 migrations 目录，跳过');
    return { applied: [], skipped: true };
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql') && !name.startsWith('_'))
    .sort();

  if (files.length === 0) {
    log('没有迁移文件');
    return { applied: [], skipped: true };
  }

  const postgres = require('postgres');
  const sql = postgres(databaseUrl, { max: 1, idle_timeout: 5, connect_timeout: 15 });

  try {
    await sql`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name varchar(200) PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `;

    const done = await sql`SELECT name FROM schema_migrations`;
    const applied = new Set(done.map((row) => row.name));

    const newlyApplied = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      const body = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      log(`执行 ${file} …`);
      await sql.unsafe(body);
      await sql`INSERT INTO schema_migrations (name) VALUES (${file}) ON CONFLICT DO NOTHING`;
      newlyApplied.push(file);
    }

    if (newlyApplied.length === 0) {
      log(`数据库已是最新（${files.length} 个迁移全部已执行）`);
    } else {
      log(`完成，新执行 ${newlyApplied.length} 个迁移`);
    }

    return { applied: newlyApplied, total: files.length };
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
}

if (require.main === module) {
  main()
    .then((result) => {
      if (process.argv.includes('--json')) {
        process.stdout.write(JSON.stringify(result) + '\n');
      }
      process.exit(0);
    })
    .catch((error) => {
      process.stderr.write(`[migrate] 失败：${error.message}\n`);
      process.exit(1);
    });
}

module.exports = { main };
