#!/usr/bin/env node
'use strict';

// 常驻守护：保证工作台三层服务不因终端关闭或进程崩溃而整体消失。
// 单实例保护：8080 已在监听时直接退出，避免重复拉起造成端口冲突。
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const fs = require('node:fs');

const projectRoot = path.resolve(__dirname, '..');
const logDir = path.join(projectRoot, 'logs');
fs.mkdirSync(logDir, { recursive: true });

// 日志文件可能被上一代守护进程占用，这里自动降级到带时间戳的备用文件。
function pickLogFile() {
  return path.join(logDir, 'workbench-supervisor.log');
}

let activeLogFile = pickLogFile();

/** 日志超过 5MB 就滚动一次，避免无限增长把磁盘写满 */
const MAX_LOG_BYTES = 5 * 1024 * 1024;

function rotateIfNeeded(file) {
  try {
    const stat = fs.statSync(file);
    if (stat.size < MAX_LOG_BYTES) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.renameSync(file, file.replace(/\.log$/, `.${stamp}.log`));
    // 只保留最近 5 个归档
    const dir = path.dirname(file);
    const base = path.basename(file).replace(/\.log$/, '');
    const archives = fs
      .readdirSync(dir)
      .filter((name) => name.startsWith(`${base}.`) && name.endsWith('.log'))
      .sort();
    while (archives.length > 5) {
      const oldest = archives.shift();
      try {
        fs.unlinkSync(path.join(dir, oldest));
      } catch {
        /* 忽略 */
      }
    }
  } catch {
    /* 文件不存在或不可访问，忽略 */
  }
}

function writeLog(text) {
  const candidates = [activeLogFile, path.join(logDir, `supervisor-${Date.now()}.log`)];
  for (const file of candidates) {
    try {
      rotateIfNeeded(file);
      fs.appendFileSync(file, text);
      activeLogFile = file;
      return;
    } catch {
      // 换下一个候选文件
    }
  }
}

function log(message) {
  writeLog(`[${new Date().toLocaleString('zh-CN')}] ${message}\n`);
}

function portInUse(port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
    socket.connect(port, '127.0.0.1');
  });
}

// 单实例用 PID 锁判断，不能用「8080 是否被占用」——残留进程占着端口会让新守护直接退出，
// 结果看起来像"启动成功"，实际什么都没托管。
const lockFile = path.join(logDir, 'workbench.pid');

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireLock() {
  if (fs.existsSync(lockFile)) {
    const pid = Number(fs.readFileSync(lockFile, 'utf8').trim());
    if (pid && pid !== process.pid && isAlive(pid)) {
      return false;
    }
  }
  fs.writeFileSync(lockFile, String(process.pid));
  return true;
}

function releaseLock() {
  try {
    const pid = Number(fs.readFileSync(lockFile, 'utf8').trim());
    if (pid === process.pid) fs.unlinkSync(lockFile);
  } catch {
    // 忽略
  }
}

async function main() {
  if (!acquireLock()) {
    log('another supervisor already running, skip');
    return;
  }

  process.on('SIGINT', () => {
    releaseLock();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    releaseLock();
    process.exit(0);
  });

  const entry = path.join(projectRoot, 'scripts', 'dev-local-only.js');
  const upgradeFlag = path.join(projectRoot, 'logs', '.upgrading');
  for (;;) {
    // 升级进行中：暂停拉起，等升级脚本结束后再启动新版本
    while (fs.existsSync(upgradeFlag)) {
      log('升级进行中，暂停启动');
      await new Promise((resolveWait) => setTimeout(resolveWait, 3000));
    }
    log('starting workbench');
    const child = spawn(process.execPath, [entry], {
      cwd: projectRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    child.stdout.on('data', (chunk) => writeLog(chunk.toString()));
    child.stderr.on('data', (chunk) => writeLog(chunk.toString()));

    const code = await new Promise((resolve) => {
      child.once('exit', (exitCode) => resolve(exitCode ?? 1));
      child.once('error', (error) => {
        log(`spawn error: ${error.message}`);
        resolve(1);
      });
    });

    log(`supervisor child exited with code ${code}, restart in 10s`);
    await new Promise((resolve) => setTimeout(resolve, 10000));
  }
}

main().catch((error) => {
  log(`fatal: ${error && error.message ? error.message : String(error)}`);
  process.exit(1);
});
