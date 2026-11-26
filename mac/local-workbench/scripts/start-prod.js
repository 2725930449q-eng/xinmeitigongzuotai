#!/usr/bin/env node
'use strict';

/**
 * 跨平台生产启动入口（替代 NODE_ENV=production node main.js）。
 * Windows CMD 不认 `KEY=value cmd` 的写法，这里改用 Node 设置环境变量。
 */

const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const entry = path.join(root, 'dist', 'server', 'main.js');

const result = spawnSync(process.execPath, [entry], {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
  env: { ...process.env, NODE_ENV: 'production' },
});

process.exit(result.status ?? 1);
