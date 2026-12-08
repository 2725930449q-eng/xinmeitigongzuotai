#!/usr/bin/env node
'use strict';

/** 便携版停止：数据库优雅关闭，其余按 PID 结束 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');

// 1. 工作台与代理：直接结束进程
let stopped = 0;
for (const name of ['server.pid', 'agent.pid']) {
  const file = path.join(DATA, name);
  try {
    const pid = Number(fs.readFileSync(file, 'utf8').trim());
    if (pid) {
      const r = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      if (r.status === 0) {
        stopped += 1;
        console.log('已停止 ' + name.replace('.pid', '') + ' PID ' + pid);
      }
    }
    fs.rmSync(file, { force: true });
  } catch { }
}

// 2. 数据库：优先 pg_ctl 优雅关闭
const pgCtl = [
  path.join(ROOT, 'pgsql', 'bin', 'pg_ctl.exe'),
  path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'LiangceRuntime', 'pgsql', 'bin', 'pg_ctl.exe'),
].find((file) => fs.existsSync(file));

let pgStopped = false;
if (pgCtl) {
  const r = spawnSync(pgCtl, ['-D', path.join(DATA, 'pg'), 'stop', '-m', 'fast', '-W'], {
    encoding: 'utf8', windowsHide: true, timeout: 30000,
  });
  if (r.status === 0) {
    pgStopped = true;
    stopped += 1;
    console.log('数据库已优雅关闭');
  }
}

// 3. pg_ctl 失败时按 postmaster.pid 兜底
if (!pgStopped) {
  try {
    const first = fs.readFileSync(path.join(DATA, 'pg', 'postmaster.pid'), 'utf8').split('\n')[0].trim();
    const pid = Number(first);
    if (pid) {
      const r = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      if (r.status === 0) { stopped += 1; console.log('已强制停止数据库 PID ' + pid); }
    }
  } catch { }
}

try { fs.rmSync(path.join(DATA, 'postgres.pid'), { force: true }); } catch { }

if (!stopped) console.log('没有在运行');
setTimeout(() => process.exit(0), 800);
