#!/usr/bin/env node
'use strict';

/**
 * 便携版启动器 v2.3.8
 *
 * 设计要点：
 * 1. PostgreSQL 程序放 ASCII 路径；无权限建链接时复制到 PUBLIC。
 * 2. 用 pg_ctl -W start 启动数据库（不等待），避免 Windows Terminal 窗口风暴。
 * 3. 数据库 PID 从 data/pg/postmaster.pid 读取，停止时用 pg_ctl stop -m fast。
 * 4. 端口被占用时自动向后找一个空闲端口。
 */
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'app', 'local-workbench');
const AGENT = path.join(ROOT, 'app', 'local-agent-working');
const NODE = path.join(ROOT, 'runtime', 'node.exe');
const LOG_DIR = path.join(ROOT, 'logs');
const DATA_DIR = path.join(ROOT, 'data');
const PG_DATA = path.join(DATA_DIR, 'pg');

let PgPort = Number(process.env.LIANGCE_PG_PORT || 5433);
let AppPort = Number(process.env.LIANGCE_APP_PORT || 3000);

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
    } catch { /* 下一个 */ }
  }
  return null;
}

function copyRuntime() {
  const base = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'LiangceRuntime');
  const target = path.join(base, 'pgsql');
  if (fs.existsSync(path.join(target, 'bin', 'postgres.exe'))) return target;
  say('没有权限创建链接，正在把数据库程序复制到 ' + base + '（约 120MB，只需一次）…');
  try { copyDir(path.join(ROOT, 'pgsql'), target); } catch (error) { fail('复制数据库程序失败：' + error.message); }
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
    PG_BIN = path.join(copyRuntime(), 'bin');
    say('数据库使用复制到 ASCII 目录的程序：' + path.dirname(PG_BIN));
  }
}

for (const exe of ['initdb.exe', 'postgres.exe', 'psql.exe', 'pg_ctl.exe']) {
  if (!fs.existsSync(path.join(PG_BIN, exe))) fail('缺少数据库程序：' + exe);
}
if (!fs.existsSync(NODE)) fail('缺少 runtime\\node.exe');

const pg = (exe) => path.join(PG_BIN, exe);
const run = (exe, args, options = {}) =>
  spawnSync(exe, args, { encoding: 'utf8', windowsHide: true, ...options });

function portFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });
}

function canConnect(port = PgPort) {
  const r = run(pg('psql.exe'), ['-h', '127.0.0.1', '-p', String(port), '-U', 'liangce', '-d', 'postgres', '-tAc', 'SELECT 1']);
  return r.status === 0 && String(r.stdout || '').trim() === '1';
}

function readPgPid() {
  try {
    const first = fs.readFileSync(path.join(PG_DATA, 'postmaster.pid'), 'utf8').split('\n')[0].trim();
    return Number(first) || 0;
  } catch { return 0; }
}

function pidAlive(pid) {
  if (!pid) return false;
  const r = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV'], { encoding: 'utf8' });
  return String(r.stdout || '').includes(String(pid));
}

/** 上次异常退出留下的 postmaster.pid 会让 pg_ctl 误判 */
function clearStalePid() {
  const pid = readPgPid();
  if (pid && !pidAlive(pid)) {
    try { fs.rmSync(path.join(PG_DATA, 'postmaster.pid'), { force: true }); } catch { }
  }
}

function recordPgPid() {
  const pid = readPgPid();
  if (pid) {
    try { fs.writeFileSync(path.join(DATA_DIR, 'postgres.pid'), String(pid), 'utf8'); } catch { }
  }
}

function startPostgres() {
  clearStalePid();
  const logFile = path.join(LOG_DIR, 'postgres-ctl.log');
  say('启动数据库（端口 ' + PgPort + '）…');
  // -W：不等待启动完成，由下面的连接轮询判断；避免某些环境 pg_ctl 卡住
  const r = run(
    pg('pg_ctl.exe'),
    ['-D', PG_DATA, '-o', `-p ${PgPort} -h 127.0.0.1`, '-l', logFile, '-W', 'start'],
    { timeout: 30000 },
  );
  if (r.status === 0) return;

  // 兜底：直接起 postgres（用隐藏窗口；pg_ctl 不可用时才会走到这里）
  say('pg_ctl 启动失败，改用直接启动…');
  const out = fs.openSync(path.join(LOG_DIR, 'postgres.out.log'), 'a');
  const err = fs.openSync(path.join(LOG_DIR, 'postgres.err.log'), 'a');
  const child = spawn(pg('postgres.exe'), ['-D', PG_DATA, '-p', String(PgPort), '-h', '127.0.0.1'], {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', out, err],
  });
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
  // ---------- 端口避让 ----------
  if (!(await portFree(PgPort)) && !canConnect(PgPort)) {
    const base = PgPort;
    PgPort += 1;
    while (PgPort < base + 20 && !(await portFree(PgPort))) PgPort += 1;
    say('数据库端口被占用，改用 ' + PgPort);
  }
  if (!(await portFree(AppPort))) {
    const already = await healthy();
    if (!already) {
      const base = AppPort;
      AppPort += 1;
      while (AppPort < base + 20 && !(await portFree(AppPort))) AppPort += 1;
      say('工作台端口被占用，改用 ' + AppPort);
    }
  }

  // ---------- 1. initdb ----------
  if (!fs.existsSync(path.join(PG_DATA, 'PG_VERSION'))) {
    say('首次启动：初始化数据库（约 15 秒）…');
    const r = run(pg('initdb.exe'), ['-D', PG_DATA, '-U', 'liangce', '-A', 'trust', '-E', 'UTF8', '--locale=C']);
    fs.writeFileSync(path.join(LOG_DIR, 'initdb.log'), (r.stdout || '') + (r.stderr || ''), 'utf8');
    if (r.status !== 0) fail('初始化数据库失败，看 logs\\initdb.log');
  }

  // ---------- 2. 启动数据库 ----------
  if (!canConnect()) {
    startPostgres();
    if (!(await waitFor(canConnect, 40000))) fail('数据库没有启动，看 logs\\postgres-ctl.log');
  }
  recordPgPid();

  // ---------- 3. 建库 ----------
  const dbExists = run(pg('psql.exe'), [
    '-h', '127.0.0.1', '-p', String(PgPort), '-U', 'liangce', '-d', 'postgres', '-tAc',
    "SELECT 1 FROM pg_database WHERE datname='liangce_workbench'",
  ]);
  if (String(dbExists.stdout || '').trim() !== '1') {
    say('创建数据库…');
    const created = run(pg('psql.exe'), [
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

  // ---------- 7. 发布代理 ----------
  const agentMain = path.join(AGENT, 'local_agent.py');
  const agentPython = path.join(ROOT, 'python', 'python.exe');
  if (fs.existsSync(agentMain) && fs.existsSync(agentPython)) {
    const pidFile = path.join(DATA_DIR, 'agent.pid');
    let running = false;
    try {
      const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
      if (pid) {
        const r = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV'], { encoding: 'utf8' });
        running = String(r.stdout || '').includes(String(pid));
      }
    } catch { running = false; }

    if (!running) {
      say('启动发布代理…');
      const out = fs.openSync(path.join(LOG_DIR, 'agent.out.log'), 'a');
      const err = fs.openSync(path.join(LOG_DIR, 'agent.err.log'), 'a');
      const agentEnv = {
        ...process.env,
        PYTHONUTF8: '1',
        LC_AGENT_BASE_URL: `http://127.0.0.1:${AppPort}`,
      };
      // 包内自带 Chromium 时让 Playwright 用它；没有 browsers 目录（旧便携版升级上来）时
      // 不设置该变量，让代理正常使用系统 Chrome
      const browsersDir = path.join(ROOT, 'browsers');
      if (fs.existsSync(browsersDir)) agentEnv.PLAYWRIGHT_BROWSERS_PATH = browsersDir;
      const child = spawn(agentPython, [agentMain], {
        cwd: AGENT,
        env: agentEnv,
        detached: true,
        stdio: ['ignore', out, err],
        windowsHide: true,
      });
      child.unref();
      try { fs.writeFileSync(pidFile, String(child.pid), 'utf8'); } catch { }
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
