#!/usr/bin/env node
'use strict';

// 确保业务库存在。
// 包内的 PostgreSQL 运行时只有服务端（initdb / pg_ctl / postgres），没有 psql 客户端，
// 所以建库统一走 Node 驱动，避免额外依赖。
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const envFile = path.join(root, '.env.local');

if (!fs.existsSync(envFile)) {
  console.error('缺少配置文件 .env.local');
  process.exit(1);
}

const dotenv = require('dotenv');
const env = dotenv.parse(fs.readFileSync(envFile));
if (!env.DATABASE_URL) {
  console.error('配置里缺少 DATABASE_URL');
  process.exit(1);
}

let target;
let admin;
try {
  target = new URL(env.DATABASE_URL);
  admin = new URL(env.DATABASE_URL);
} catch {
  console.error('DATABASE_URL 格式不正确');
  process.exit(1);
}

const dbName = decodeURIComponent(target.pathname.replace(/^\//, ''));
if (!dbName) {
  console.error('DATABASE_URL 里没有数据库名');
  process.exit(1);
}
admin.pathname = '/postgres';

// 库名只允许常规标识符，避免拼接注入
if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(dbName)) {
  console.error(`数据库名不合法：${dbName}`);
  process.exit(1);
}

const postgres = require('postgres');

(async () => {
  const sql = postgres(admin.toString(), { max: 1, onnotice: () => {} });
  try {
    const rows = await sql`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
    if (rows.length) {
      console.log(`[db] 业务库 ${dbName} 已存在`);
    } else {
      await sql.unsafe(`CREATE DATABASE "${dbName}"`);
      console.log(`[db] 业务库 ${dbName} 已创建`);
    }
  } finally {
    await sql.end({ timeout: 3 });
  }
})().catch((error) => {
  // 不打印连接串
  console.error(`[db] 建库失败：${error && error.message ? error.message : '未知错误'}`);
  process.exit(1);
});
