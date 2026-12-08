#!/usr/bin/env node
'use strict';

/**
 * 跨平台构建入口（替代原来的 ./scripts/build.sh）。
 *
 * 原脚本依赖 bash / rm -rf / du / find，Windows 原生 CMD 跑不了；
 * 本机部署只需要「编译后端 + 打包前端」，所以用 Node 重写这一段。
 *
 * 大堆内存与 CI 风格的路由生成、依赖裁剪原有脚本仍保留为 build:legacy。
 */

const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const node = process.execPath;
const nestCli = path.join(root, 'node_modules', '@nestjs', 'cli', 'bin', 'nest.js');
const viteCli = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

function run(label, args) {
  console.log(`\n[build] ${label}`);
  const result = spawnSync(node, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' },
    windowsHide: true,
  });
  if (result.status !== 0) {
    console.error(`[build] ${label} 失败（退出码 ${result.status}）`);
    process.exit(result.status || 1);
  }
}

console.log('[build] 目标：后端 dist/server + 前端 dist/client');

run('编译后端', [nestCli, 'build']);
run('打包前端', [viteCli, 'build', '--config', path.join(root, 'vite.config.ts')]);


// 预设把 vite root 指在项目根，构建时 index.html 会多进一层 dist/client/client。
// 这里统一压平，保证后端找得到 dist/client/index.html。
function flattenClientOutput() {
  const fs = require('node:fs');
  const clientDir = path.join(root, 'dist', 'client');
  const nestedDir = path.join(clientDir, 'client');
  if (!fs.existsSync(nestedDir)) return;
  for (const entry of fs.readdirSync(nestedDir, { withFileTypes: true })) {
    const from = path.join(nestedDir, entry.name);
    const to = path.join(clientDir, entry.name);
    fs.rmSync(to, { recursive: true, force: true });
    fs.renameSync(from, to);
  }
  fs.rmSync(nestedDir, { recursive: true, force: true });
  console.log('[build] 已压平 dist/client/client → dist/client');
}

flattenClientOutput();

console.log('\n[build] 完成');
