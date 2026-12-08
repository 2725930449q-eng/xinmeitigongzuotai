#!/usr/bin/env node
'use strict';

/** 便携版停止：按启动器写的 PID 停工作台 / 代理 / 数据库 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');

let stopped = 0;
for (const name of ['server.pid', 'agent.pid', 'postgres.pid']) {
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

if (!stopped) console.log('没有在运行');
setTimeout(() => process.exit(0), 800);
