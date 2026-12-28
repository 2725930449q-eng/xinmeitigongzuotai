#!/usr/bin/env node
'use strict';

// 发布代理常驻守护：崩溃后 10 秒自动重启，单实例运行。
// 不注册开机自启，需要时双击「启动发布代理.cmd」或手动运行本脚本。
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const logDir = path.join(root, 'logs');
fs.mkdirSync(logDir, { recursive: true });

const logFile = path.join(logDir, 'agent-supervisor.log');
const lockFile = path.join(logDir, 'agent.pid');
// Playwright 启动浏览器时会往临时目录写文件；受限环境下系统 Temp 会 EPERM。
// 统一把临时目录指到项目内，任何启动方式都生效。
const tmpDir = path.join(logDir, 'tmp');
try {
  fs.mkdirSync(tmpDir, { recursive: true });
} catch {
  // 已存在
}

function log(message) {
  const line = `[${new Date().toLocaleString('zh-CN')}] ${message}\n`;
  try {
    fs.appendFileSync(logFile, line);
  } catch {
    // 日志失败不影响主流程
  }
}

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
    if (pid && isAlive(pid)) {
      log(`another agent supervisor is running (pid ${pid}), skip`);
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

/**
 * 找 Python：源码部署用 venv，便携版用包内自带的 python/python.exe。
 * 工作台启动本脚本时会通过 LIANGCE_AGENT_PYTHON 直接指定，优先用它。
 */
function resolvePython() {
  const candidates = [];
  if (process.env.LIANGCE_AGENT_PYTHON) {
    candidates.push({ python: process.env.LIANGCE_AGENT_PYTHON, source: 'env' });
  }
  // macOS / Linux 源码部署：venv 的 bin 目录
  candidates.push({ python: path.join(root, 'venv', 'bin', 'python3'), source: 'venv-posix' });
  candidates.push({ python: path.join(root, 'venv', 'bin', 'python'), source: 'venv-posix' });
  // Windows 源码部署
  candidates.push({ python: path.join(root, 'venv', 'Scripts', 'python.exe'), source: 'venv-win' });
  // 便携版：<部署根>/app/local-agent-working → 上两层是部署根
  const deploymentRoot = path.resolve(root, '..', '..');
  if (process.platform === 'win32') {
    candidates.push({ python: path.join(deploymentRoot, 'python', 'python.exe'), source: 'portable' });
  } else {
    candidates.push({ python: path.join(deploymentRoot, 'python', 'bin', 'python3'), source: 'portable' });
  }

  for (const candidate of candidates) {
    if (candidate.python && fs.existsSync(candidate.python)) {
      log(`using python (${candidate.source}): ${candidate.python}`);
      return candidate.python;
    }
  }
  log(`python not found, tried: ${candidates.map((item) => item.python).join(' | ')}`);
  return null;
}

async function main() {
  if (!acquireLock()) return;

  const python = resolvePython();
  if (!python) {
    log('未找到 Python 运行环境：源码部署需要 venv，便携版需要包内 python/python.exe');
    releaseLock();
    process.exit(1);
  }

  process.on('SIGINT', () => {
    releaseLock();
    process.exit(0);
  });

  for (;;) {
    log('starting publish agent');
    // -u：输出不缓冲，否则重定向到文件时日志会长时间看不到内容
    const child = spawn(python, ['-u', 'local_agent.py'], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      // 日志重定向后 stdout 不再是控制台，默认会用 GBK，遇到 emoji 直接崩。
      // 强制 Python 全程使用 UTF-8。
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
        TMP: tmpDir,
        TEMP: tmpDir,
        TMPDIR: tmpDir,
      },
    });
    child.stdout.on('data', (chunk) => {
      try {
        fs.appendFileSync(logFile, chunk);
      } catch {
        // 忽略
      }
    });
    child.stderr.on('data', (chunk) => {
      try {
        fs.appendFileSync(logFile, chunk);
      } catch {
        // 忽略
      }
    });

    const code = await new Promise((resolve) => {
      child.once('exit', (exitCode) => resolve(exitCode ?? 1));
      child.once('error', (error) => {
        log(`spawn error: ${error.message}`);
        resolve(1);
      });
    });

    log(`agent exited with code ${code}, restart in 10s`);
    await new Promise((resolve) => setTimeout(resolve, 10000));
  }
}

main().catch((error) => {
  log(`fatal: ${error && error.message ? error.message : String(error)}`);
  releaseLock();
  process.exit(1);
});
