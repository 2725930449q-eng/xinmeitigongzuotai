#!/usr/bin/env node
'use strict';

// 生产模式守护：只托管编译后的后端（dist/server/main.js）。
// 该进程同时提供页面与接口，因此不再需要单独的前端 dev server。
// 职责：崩溃自动重启、日志滚动、单实例保护。
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');

const projectRoot = path.resolve(__dirname, '..');
const logDir = path.join(projectRoot, 'logs');
fs.mkdirSync(logDir, { recursive: true });

// 生产入口不会自己读本地配置，这里在拉起子进程前注入 .env.local
const envFile = path.join(projectRoot, '.env.local');
if (fs.existsSync(envFile)) {
  try {
    const dotenv = require('dotenv');
    const parsed = dotenv.parse(fs.readFileSync(envFile));
    for (const [key, value] of Object.entries(parsed)) {
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch (error) {
    process.stderr.write(`读取 .env.local 失败：${error.message}\n`);
  }
}

// 生产守护也要负责幂等迁移：桌面服务可能直接启动本脚本，绕过 prod-start.sh。
// 迁移失败时不启动旧代码，避免用户看到「消息发不出去」这类半升级状态。
const migrationScript = path.join(projectRoot, 'scripts', 'run-migrations.js');
if (fs.existsSync(migrationScript)) {
  const migration = spawnSync(process.execPath, [migrationScript], {
    cwd: projectRoot,
    env: process.env,
    encoding: 'utf8',
  });
  if (migration.stdout) process.stdout.write(migration.stdout);
  if (migration.stderr) process.stderr.write(migration.stderr);
  if (migration.status !== 0) {
    process.stderr.write('数据库结构升级失败，工作台服务未启动。\n');
    process.exit(migration.status || 1);
  }
}

const MAX_LOG_BYTES = 5 * 1024 * 1024;
const lockFile = path.join(logDir, 'workbench.pid');

function rotateIfNeeded(file) {
  try {
    if (fs.statSync(file).size < MAX_LOG_BYTES) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const archived = file.replace(/\.log$/, `.${stamp}.log`);
    fs.renameSync(file, archived);
    const dir = path.dirname(file);
    const base = path.basename(file).replace(/\.log$/, '');
    const archives = fs.readdirSync(dir)
      .filter((name) => name.startsWith(`${base}.`) && name.endsWith('.log'))
      .sort();
    while (archives.length > 5) {
      try { fs.unlinkSync(path.join(dir, archives.shift())); } catch { /* 忽略 */ }
    }
  } catch { /* 不存在或不可访问 */ }
}

let activeLogFile = path.join(logDir, 'workbench-supervisor.log');

function writeLog(text) {
  for (const file of [activeLogFile, path.join(logDir, `supervisor-${Date.now()}.log`)]) {
    try {
      rotateIfNeeded(file);
      fs.appendFileSync(file, text);
      activeLogFile = file;
      return;
    } catch { /* 换下一个候选文件 */ }
  }
}

function log(message) {
  writeLog(`[${new Date().toLocaleString('zh-CN')}] ${message}\n`);
}

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function acquireLock() {
  if (fs.existsSync(lockFile)) {
    const pid = Number(fs.readFileSync(lockFile, 'utf8').trim());
    if (pid && pid !== process.pid && isAlive(pid)) return false;
  }
  fs.writeFileSync(lockFile, String(process.pid));
  return true;
}

function releaseLock() {
  try {
    if (Number(fs.readFileSync(lockFile, 'utf8').trim()) === process.pid) fs.unlinkSync(lockFile);
  } catch { /* 忽略 */ }
}

async function main() {
  if (!acquireLock()) {
    log('已有守护进程在运行，本次跳过');
    return;
  }
  const stop = () => { releaseLock(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  const entry = path.join(projectRoot, 'dist', 'server', 'main.js');
  const upgradeFlag = path.join(logDir, '.upgrading');

  while (!fs.existsSync(entry)) {
    log(`等待编译产物：${entry}`);
    await new Promise((r) => setTimeout(r, 5000));
  }

  for (;;) {
    while (fs.existsSync(upgradeFlag)) {
      log('升级进行中，暂停启动');
      await new Promise((r) => setTimeout(r, 3000));
    }
    log('启动工作台（生产模式）');
    const child = spawn(process.execPath, [entry], {
      cwd: projectRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, NODE_ENV: 'production' },
    });
    child.stdout.on('data', (c) => writeLog(c.toString()));
    child.stderr.on('data', (c) => writeLog(c.toString()));

    const code = await new Promise((resolve) => {
      child.once('exit', (exitCode) => resolve(exitCode ?? 1));
      child.once('error', (error) => {
        log(`启动失败：${error.message}`);
        resolve(1);
      });
    });

    log(`工作台进程退出（代码 ${code}），10 秒后自动重启`);
    await new Promise((r) => setTimeout(r, 10000));
  }
}

main().catch((error) => {
  log(`致命错误：${error && error.message ? error.message : String(error)}`);
  process.exit(1);
});
