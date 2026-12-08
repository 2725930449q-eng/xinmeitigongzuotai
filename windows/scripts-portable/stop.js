#!/usr/bin/env node
'use strict';

/** 便携版停止：只停本目录启动的 node 与 postgres */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'app', 'local-workbench');

let pgBase = ROOT;
if (!/^[\x20-\x7e]+$/.test(ROOT) && fs.existsSync('C:\\LiangcePortable')) {
  pgBase = 'C:\\LiangcePortable';
}
const PG_DATA = path.join(pgBase, 'data', 'pg');
const PID_FILE = path.join(pgBase, 'data', 'server.pid');

const list = spawnSync('powershell', [
  '-NoProfile', '-Command',
  "Get-CimInstance Win32_Process | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress",
], { encoding: 'utf8', windowsHide: true });

let procs = [];
try {
  const parsed = JSON.parse(list.stdout || '[]');
  procs = Array.isArray(parsed) ? parsed : [parsed];
} catch {
  procs = [];
}

let stopped = 0;

// 服务进程：优先用启动器写的 PID 文件，避免中文路径匹配问题
try {
  const pid = Number(fs.readFileSync(PID_FILE, 'utf8').trim());
  if (pid) {
    const r = spawnSync('taskkill', ['/PID', String(pid), '/F'], { stdio: 'ignore' });
    if (r.status === 0) { stopped += 1; console.log('已停止服务 PID ' + pid); }
  }
  fs.rmSync(PID_FILE, { force: true });
} catch { }

for (const p of procs) {
  const cmd = p.CommandLine || '';
  const isPg = p.Name === 'postgres.exe' && cmd.includes(PG_DATA);
  if (!isPg) continue;
  const r = spawnSync('taskkill', ['/PID', String(p.ProcessId), '/F'], { stdio: 'ignore' });
  if (r.status === 0) {
    stopped += 1;
    console.log('已停止 ' + p.Name + ' PID ' + p.ProcessId);
  }
}

console.log(stopped ? '已停止 ' + stopped + ' 个进程' : '没有在运行');
setTimeout(() => process.exit(0), 800);
