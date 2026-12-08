#!/usr/bin/env node
'use strict';

/**
 * 便携版启动器：不依赖系统 Node/PowerShell/PostgreSQL 参数处理，
 * 全部用包内自带的 runtime\node.exe 执行。
 *
 * 流程：中文路径 → 建 ASCII 联接 → initdb（仅首次）→ 起 PostgreSQL →
 *      建库 → 迁移 → 起服务 → 等健康检查 → 开浏览器
 */
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'app', 'local-workbench');
const NODE = path.join(ROOT, 'runtime', 'node.exe');
const LOG_DIR = path.join(ROOT, 'logs');

const PgPort = Number(process.env.LIANGCE_PG_PORT || 5433);
const AppPort = Number(process.env.LIANGCE_APP_PORT || 3000);

function say(text) {
  console.log(text);
}
function fail(text) {
  console.error('\n[失败] ' + text);
  console.error('把上面这段发给 AI 助手，或看 logs 目录。');
  process.exit(1);
}

// ---------- ASCII 路径（PostgreSQL 不支持中文路径） ----------
let pgBase = ROOT;
let link = null;
if (!/^[\x20-\x7e]+$/.test(ROOT)) {
  link = 'C:\\LiangcePortable';
  try {
    if (fs.existsSync(link)) {
      const target = fs.realpathSync(link);
      if (path.resolve(target) !== path.resolve(ROOT)) {
        spawnSync('cmd', ['/c', 'rmdir', link], { stdio: 'ignore' });
      }
    }
    if (!fs.existsSync(link)) {
      const r = spawnSync('cmd', ['/c', 'mklink', '/J', link, ROOT], { stdio: 'ignore' });
      if (r.status !== 0) throw new Error('mklink 失败');
    }
    pgBase = link;
    say('数据库使用 ASCII 路径：' + link);
  } catch (error) {
    console.warn('[警告] 无法创建 ASCII 联接，数据库可能无法初始化：' + error.message);
  }
}

const PG_BIN = path.join(pgBase, 'pgsql', 'bin');
const DATA = path.join(pgBase, 'data');
const PG_DATA = path.join(DATA, 'pg');
fs.mkdirSync(LOG_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });

for (const exe of ['initdb.exe', 'postgres.exe', 'psql.exe']) {
  if (!fs.existsSync(path.join(PG_BIN, exe))) fail('缺少 pgsql\\bin\\' + exe);
}
if (!fs.existsSync(NODE)) fail('缺少 runtime\\node.exe');

function run(exe, args, options = {}) {
  return spawnSync(exe, args, { encoding: 'utf8', windowsHide: true, ...options });
}

// ---------- 1. initdb ----------
if (!fs.existsSync(path.join(PG_DATA, 'PG_VERSION'))) {
  say('首次启动：初始化数据库（约 15 秒）…');
  const r = run(path.join(PG_BIN, 'initdb.exe'), [
    '-D', PG_DATA, '-U', 'liangce', '-A', 'trust', '-E', 'UTF8', '--locale=C',
  ]);
  fs.writeFileSync(path.join(LOG_DIR, 'initdb.log'), (r.stdout || '') + (r.stderr || ''), 'utf8');
  if (r.status !== 0) fail('初始化数据库失败，看 logs\\initdb.log');
}

function canConnect() {
  const r = run(path.join(PG_BIN, 'psql.exe'), [
    '-h', '127.0.0.1', '-p', String(PgPort), '-U', 'liangce', '-d', 'postgres', '-tAc', 'SELECT 1',
  ]);
  return r.status === 0 && String(r.stdout || '').trim() === '1';
}

// ---------- 2. 启动 PostgreSQL ----------
function startPostgres() {
  const out = fs.openSync(path.join(LOG_DIR, 'postgres.out.log'), 'a');
  const err = fs.openSync(path.join(LOG_DIR, 'postgres.err.log'), 'a');
  const child = spawn(
    path.join(PG_BIN, 'postgres.exe'),
    ['-D', PG_DATA, '-p', String(PgPort), '-h', '127.0.0.1'],
    { detached: true, stdio: ['ignore', out, err], windowsHide: true },
  );
  child.unref();
}

async function waitFor(fn, timeoutMs, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}

(async () => {
  if (!canConnect()) {
    say('启动数据库（端口 ' + PgPort + '）…');
    startPostgres();
    const ok = await waitFor(canConnect, 30000);
    if (!ok) fail('数据库没有启动，看 logs\\postgres.err.log');
  }

  // ---------- 3. 建库 ----------
  const dbExists = run(path.join(PG_BIN, 'psql.exe'), [
    '-h', '127.0.0.1', '-p', String(PgPort), '-U', 'liangce', '-d', 'postgres', '-tAc',
    "SELECT 1 FROM pg_database WHERE datname='liangce_workbench'",
  ]);
  if (String(dbExists.stdout || '').trim() !== '1') {
    say('创建数据库…');
    const created = run(path.join(PG_BIN, 'psql.exe'), [
      '-h', '127.0.0.1', '-p', String(PgPort), '-U', 'liangce', '-d', 'postgres',
      '-c', 'CREATE DATABASE liangce_workbench',
    ]);
    if (created.status !== 0) fail('创建数据库失败：' + (created.stderr || '').slice(0, 300));
  }

  // ---------- 4. 环境变量 ----------
  const env = {
    ...process.env,
    DATABASE_URL: `postgresql://liangce@127.0.0.1:${PgPort}/liangce_workbench`,
    SERVER_HOST: '127.0.0.1',
    SERVER_PORT: String(AppPort),
    NODE_ENV: 'production',
    LOCAL_STORAGE_DIR: path.join(DATA, 'uploads'),
    LOCAL_PUBLIC_BASE_URL: `http://127.0.0.1:${AppPort}`,
  };

  // ---------- 5. 迁移 ----------
  say('检查数据库结构…');
  const migrate = spawnSync(NODE, [path.join(APP, 'scripts', 'run-migrations.js')], {
    cwd: APP, env, encoding: 'utf8', windowsHide: true,
  });
  fs.writeFileSync(path.join(LOG_DIR, 'migrate.log'), (migrate.stdout || '') + (migrate.stderr || ''), 'utf8');
  if (migrate.status !== 0) fail('数据库迁移失败，看 logs\\migrate.log');

  // ---------- 6. 启动服务 ----------
  const healthy = () =>
    new Promise((resolve) => {
      const req = http.get(
        { host: '127.0.0.1', port: AppPort, path: '/api/health', timeout: 1000 },
        (res) => {
          res.resume();
          resolve(res.statusCode === 200);
        },
      );
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    });

  if (!(await healthy())) {
    say('启动工作台（端口 ' + AppPort + '）…');
    const out = fs.openSync(path.join(LOG_DIR, 'server.out.log'), 'a');
    const err = fs.openSync(path.join(LOG_DIR, 'server.err.log'), 'a');
    const child = spawn(NODE, [path.join(APP, 'dist', 'server', 'main.js')], {
      cwd: APP, env, detached: true, stdio: ['ignore', out, err], windowsHide: true,
    });
    child.unref();
    try { fs.writeFileSync(path.join(DATA, 'server.pid'), String(child.pid), 'utf8'); } catch { }
  }

  const ok = await waitFor(healthy, 60000);
  if (!ok) fail('服务没有起来，看 logs\\server.err.log');

  say('');
  say('工作台已启动：http://127.0.0.1:' + AppPort);
  if (process.env.LIANGCE_NO_BROWSER !== '1') {
    spawn('cmd', ['/c', 'start', '', `http://127.0.0.1:${AppPort}`], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
  say('关闭这个窗口不会停止服务；要停止请双击「停止工作台.cmd」');
  setTimeout(() => process.exit(0), 1500);
})();
