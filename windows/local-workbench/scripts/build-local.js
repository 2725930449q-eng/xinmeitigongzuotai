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

// 便携/本地版去掉第三方监控 SDK，避免断网拖慢首屏、避免业务数据外报
function stripExternalTelemetry() {
  const fs = require('node:fs');
  const file = path.join(root, 'dist', 'client', 'index.html');
  if (!fs.existsSync(file)) return;
  const html = fs.readFileSync(file, 'utf8');
  const cleaned = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, (block) =>
    /ibytedapm|feishucdn|bytescm|slardar/i.test(block) ? '' : block,
  );
  if (cleaned !== html) {
    fs.writeFileSync(file, cleaned, 'utf8');
    console.log('[build] 已移除外部监控脚本');
  }
}

stripExternalTelemetry();

// 构建后自检：assets 里的 JS/CSS 必须存在，index.html 不应再引用外部 CDN
function verifyClientOutput() {
  const fs = require('node:fs');
  const clientDir = path.join(root, 'dist', 'client');
  const html = fs.readFileSync(path.join(clientDir, 'index.html'), 'utf8');
  if (/ibytedapm|feishucdn|bytescm/i.test(html)) {
    console.error('[build] 自检失败：index.html 仍引用外部监控脚本');
    process.exit(1);
  }
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  if (assets.length === 0) {
    console.error('[build] 自检失败：index.html 没有引用任何 /assets 资源');
    process.exit(1);
  }
  for (const asset of assets) {
    const file = path.join(clientDir, asset.replace(/^\//, ''));
    if (!fs.existsSync(file)) {
      console.error('[build] 自检失败：缺少资源 ' + asset);
      process.exit(1);
    }
  }
  console.log('[build] 自检通过：' + assets.length + ' 个静态资源');
}

verifyClientOutput();

console.log('\n[build] 完成');
