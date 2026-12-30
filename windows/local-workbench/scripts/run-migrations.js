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
const crypto = require('node:crypto');

function log(message) {
  process.stdout.write(`[migrate] ${message}\n`);
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  // Candidate validation is restricted to the disposable LC30 cluster.
  // Normal Windows deployment is restricted to this machine's named local DB.
  // Never accept a remotely hosted PostgreSQL endpoint.
  const isolatedUrl = databaseUrl ? new URL(databaseUrl) : null;
  const isolatedMode = process.env.LC30_ISOLATED_MIGRATION === '1';
  const isolatedTarget =
    isolatedUrl?.protocol === 'postgresql:' &&
    isolatedUrl.hostname === '127.0.0.1' &&
    isolatedUrl.port === '55430' &&
    /^\/lc30_[a-z0-9_]+$/.test(isolatedUrl.pathname);
  const productionTarget =
    isolatedUrl?.protocol === 'postgresql:' &&
    isolatedUrl.hostname === '127.0.0.1' &&
    isolatedUrl.port === '5432' &&
    isolatedUrl.pathname === '/liangce_workbench';
  if (!(isolatedMode ? isolatedTarget : productionTarget)) {
    throw new Error(
      'Migration target rejected: validation requires 127.0.0.1:55430/lc30_*; Windows deployment requires 127.0.0.1:5432/liangce_workbench.',
    );
  }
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

  const safe019 = '019_windows_preserve_legacy_planning.sql';
  if (!files.includes(safe019) || files.some((file) => file.startsWith('019') && file !== safe019)) {
    throw new Error('019 migration blocked: only the separately named Windows data-preserving variant is allowed');
  }

  if (files.length === 0) {
    log('没有迁移文件');
    return { applied: [], skipped: true };
  }

  const postgres = require('postgres');
  const sql = postgres(databaseUrl, { max: 1, idle_timeout: 5, connect_timeout: 15 });

  try {
    const identity = await sql`SELECT current_database() AS db, inet_server_port() AS port`;
    const expectedPort = isolatedMode ? 55430 : 5432;
    if (identity[0].db !== isolatedUrl.pathname.slice(1) || identity[0].port !== expectedPort) {
      throw new Error('Connected PostgreSQL identity does not match the approved local target');
    }
    // A competing launcher must not apply or stamp the same migration twice.
    const lock = await sql`SELECT pg_try_advisory_lock(303001900026::bigint) AS acquired`;
    if (!lock[0].acquired) throw new Error('Another LC30 migration is running');

    // Check all existing recorded checksums before executing any new SQL.
    // Old null checksums remain null; do not fabricate historical evidence.
    const ledgerExists = await sql`SELECT to_regclass('public.schema_migrations') AS relation`;
    if (ledgerExists[0].relation) {
      const checksumColumn = await sql`
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'schema_migrations' AND column_name = 'checksum'
      `;
      const existing = checksumColumn.length
        ? await sql`SELECT name, checksum FROM schema_migrations`
        : await sql`SELECT name, NULL::text AS checksum FROM schema_migrations`;
      for (const row of existing) {
        if (row.name.startsWith('019') && row.name !== safe019) {
          throw new Error('Historical original 019 execution requires independent data-loss review; migration stopped');
        }
        if (files.includes(row.name) && row.checksum) {
          const body = fs.readFileSync(path.join(migrationsDir, row.name), 'utf8');
          const actual = crypto.createHash('sha256').update(body).digest('hex');
          if (actual !== row.checksum) throw new Error(`Recorded migration checksum mismatch: ${row.name}`);
        }
      }
    }
    await sql`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name varchar(200) PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        checksum varchar(64)
      )
    `;
    // 兼容老库：CREATE TABLE IF NOT EXISTS 不会给已存在的表补列
    await sql`ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum varchar(64)`;

    const done = await sql`SELECT name, checksum FROM schema_migrations`;
    const applied = new Set(done.map((row) => row.name));
    const recordedChecksums = new Map(done.map((row) => [row.name, row.checksum]));

    const newlyApplied = [];
    for (const file of files) {
      const body = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      const checksum = crypto.createHash('sha256').update(body).digest('hex');
      if (applied.has(file)) {
        // B-6：已执行迁移内容被改动时给出告警（不自动重跑，避免破坏数据）
        const recorded = recordedChecksums.get(file);
        if (recorded && recorded !== checksum) {
          throw new Error(`Recorded migration checksum mismatch: ${file}`);
        }
        continue;
      }
      log(`执行 ${file} …`);
      // 审计 A-7：迁移与「已执行」记录必须在同一事务里，失败自动整体回滚
      try {
        await sql.begin(async (tx) => {
          await tx.unsafe(body);
          await tx`INSERT INTO schema_migrations (name, checksum) VALUES (${file}, ${checksum}) ON CONFLICT DO NOTHING`;
        });
      } catch (error) {
        throw new Error(`迁移 ${file} 失败，已回滚：${error.message}`);
      }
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
