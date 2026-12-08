#!/usr/bin/env node
'use strict';

/**
 * 便携版启动器：不依赖系统 Node/PowerShell/PostgreSQL，全部用包内 runtime\node.exe。
 *
 * 关键设计：
 * 1. PostgreSQL 程序必须在 ASCII 路径下才能初始化；数据目录可以是中文。
 * 2. 优先用目录联接把包目录映射成 ASCII 路径；无权限时退回复制 pgsql 到 PUBLIC。
 * 3. 不依赖 pg_ctl（部分环境会卡），直接起 postgres.exe，并记录 PID。
 */
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'app', 'local-workbench');
const AGENT = path.join(ROOT, 'app', 'local-agent-working');
const NODE = path.join(ROOT, 'runtime', 'node.exe');
const LOG_DIR = path.join(ROOT, 'logs');
const DATA_DIR = path.join(ROOT, 'data');
const PG_DATA = path.join(DATA_DIR, 'pg');

const PgPort = Number(process.env.LIANGCE_PG_PORT || 5433);
const AppPort = Number(process.env.LIANGCE_APP_PORT || 3000);

function say(text) { console.log(text); }
function fail(text) {
  console.error('\n[失败] ' + text);
  console.error('把上面这段发给 AI 助手，或看 logs 目录。');
  process.exit(1);
}

fs.mkdirSync(LOG_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

const isAscii = (value) => /^[\x20-\x7e]+$/.test(value);

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dst);
    else fs.copyFileSync(src, dst);
  }
}

/** 尝试在 ASCII 位置建立指向包目录的联接；成功返回该 ASCII 路径 */
function tryLink() {
  const candidates = [
    'C:\\LiangcePortable',
    path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'LiangcePortable'),
  ];
  for (const link of candidates) {
    try {
      if (fs.existsSync(link)) {
        let same = false;
        try { same = path.resolve(fs.realpathSync(link)) === path.resolve(ROOT); } catch { same = false; }
        if (same) return link;
        spawnSync('cmd', ['/c', 'rmdir', link], { stdio: 'ignore' });
      }
      const r = spawnSync('cmd', ['/c', 'mklink', '/J', link, ROOT], { stdio: 'ignore' });
      if (r.status !== 0) continue;
      if (fs.existsSync(path.join(link, 'pgsql', 'bin', 'postgres.exe'))) return link;
    } catch {
      /* 试下一个位置 */
    }
  }
  return null;
}

/** 兜底：把 pgsql 程序复制到 ASCII 目录（数据目录仍留在包内） */
function copyRuntime() {
  const base = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'LiangceRuntime');
  const target = path.join(base, 'pgsql');
  if (fs.existsSync(path.join(target, 'bin', 'postgres.exe'))) return target;
  say('没有权限创建链接，正在把数据库程序复制到 ' + base + '（约 120MB，只需一次）…');
  try {
    copyDir(path.join(ROOT, 'pgsql'), target);
  } catch (error) {
    fail('复制数据库程序失败：' + error.message);
  }
  return target;
}

let PG_BIN;
if (isAscii(ROOT) && process.env.LIANGCE_FORCE_COPY !== '1') {
  PG_BIN = path.join(ROOT, 'pgsql', 'bin');
} else {
  const linked = process.env.LIANGCE_FORCE_COPY === '1' ? null : tryLink();
  if (linked) {
    PG_BIN = path.join(linked, 'pgsql', 'bin');
    say('数据库使用 ASCII 链接：' + linked);
  } else {
    const copied = copyRuntime();
    PG_BIN = path.join(copied, 'bin');
    say('数据库使用复制到 ASCII 目录的程序：' + copied);
  }
}

for (const exe of ['initdb.exe', 'postgres.exe', 'psql.exe']) {
  if (!fs.existsSync(path.join(PG_BIN, exe))) fail('缺少数据库程序：' + exe);
}
if (!fs.existsSync(NODE)) fail('缺少 runtime\\node.exe');

function run(exe, args) {
  return spawnSync(exe, args, { encoding: 'utf8', windowsHide: true });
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
  try { fs.writeFileSync(path.join(DATA_DIR, 'postgres.pid'), String(child.pid), 'utf8'); } catch { }
}

async function waitFor(fn, timeoutMs, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}

const healthy = () =>
  new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: AppPort, path: '/api/health', timeout: 1000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });

(async () => {
  if (!canConnect()) {
    say('启动数据库（端口 ' + PgPort + '）…');
    startPostgres();
    if (!(await waitFor(canConnect, 30000))) fail('数据库没有启动，看 logs\\postgres.err.log');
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
    LOCAL_STORAGE_DIR: path.join(DATA_DIR, 'uploads'),
    LOCAL_PUBLIC_BASE_URL: `http://127.0.0.1:${AppPort}`,
  };

  // ---------- 5. 迁移 ----------
  say('检查数据库结构…');
  const migrate = spawnSync(NODE, [path.join(APP, 'scripts', 'run-migrations.js')], {
    cwd: APP, env, encoding: 'utf8', windowsHide: true,
  });
  fs.writeFileSync(path.join(LOG_DIR, 'migrate.log'), (migrate.stdout || '') + (migrate.stderr || ''), 'utf8');
  if (migrate.status !== 0) fail('数据库迁移失败，看 logs\\migrate.log');

  // ---------- 6. 启动工作台 ----------
  if (!(await healthy())) {
    say('启动工作台（端口 ' + AppPort + '）…');
    const out = fs.openSync(path.join(LOG_DIR, 'server.out.log'), 'a');
    const err = fs.openSync(path.join(LOG_DIR, 'server.err.log'), 'a');
    const child = spawn(NODE, [path.join(APP, 'dist', 'server', 'main.js')], {
      cwd: APP, env, detached: true, stdio: ['ignore', out, err], windowsHide: true,
    });
    child.unref();
    try { fs.writeFileSync(path.join(DATA_DIR, 'server.pid'), String(child.pid), 'utf8'); } catch { }
  }

  if (!(await waitFor(healthy, 60000))) fail('工作台没有起来，看 logs\\server.err.log');

  // ---------- 7. 启动发布代理（如果包含） ----------
  const agentMain = path.join(AGENT, 'local_agent.py');
  const agentPython = path.join(ROOT, 'python', 'python.exe');
  if (fs.existsSync(agentMain) && fs.existsSync(agentPython)) {
    const agentPidFile = path.join(DATA_DIR, 'agent.pid');
    const agentUp = () => {
      try {
        const pid = Number(fs.readFileSync(agentPidFile, 'utf8').trim());
        if (!pid) return false;
        const r = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV'], { encoding: 'utf8' });
        return String(r.stdout || '').includes(String(pid));
      } catch { return false; }
    };
    if (!agentUp()) {
      say('启动发布代理…');
      const out = fs.openSync(path.join(LOG_DIR, 'agent.out.log'), 'a');
      const err = fs.openSync(path.join(LOG_DIR, 'agent.err.log'), 'a');
      const child = spawn(agentPython, [agentMain], {
        cwd: AGENT,
        env: { ...process.env, PYTHONUTF8: '1', LC_AGENT_BASE_URL: `http://127.0.0.1:${AppPort}` },
        detached: true,
        stdio: ['ignore', out, err],
        windowsHide: true,
      });
      child.unref();
      try { fs.writeFileSync(path.join(DATA_DIR, 'agent.pid'), String(child.pid), 'utf8'); } catch { }
    }
  }

  say('');
  say('工作台已启动：http://127.0.0.1:' + AppPort);
  if (process.env.LIANGCE_NO_BROWSER !== '1') {
    spawn('cmd', ['/c', 'start', '', `http://127.0.0.1:${AppPort}`], {
      detached: true, stdio: 'ignore', windowsHide: true,
    }).unref();
  }
  say('关闭这个窗口不会停止服务；要停止请双击「停止工作台.cmd」');
  setTimeout(() => process.exit(0), 1500);
})();
