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

function run(label, args, extraEnv = {}) {
  console.log(`\n[build] ${label}`);
  const result = spawnSync(node, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production', ...extraEnv },
    windowsHide: true,
  });
  if (result.status !== 0) {
    console.error(`[build] ${label} 失败（退出码 ${result.status}）`);
    process.exit(result.status || 1);
  }
}

console.log('[build] 目标：后端 dist/server + 前端 dist/client');

const fs = require('node:fs');
const distDir = path.join(root, 'dist');
const clientDir = path.join(distDir, 'client');
const stagingDir = path.join(distDir, 'client-staging');
const previousDir = path.join(distDir, 'client-previous');

run('编译后端', [nestCli, 'build']);

// 前端先输出到临时目录，避免重新构建期间在线服务读不到 index.html 而 500
fs.rmSync(stagingDir, { recursive: true, force: true });
run('打包前端', [viteCli, 'build', '--config', path.join(root, 'vite.config.ts')], {
  WB_CLIENT_OUT_DIR: 'dist/client-staging',
});

// 预设可能把 index.html 多包一层目录，这里统一压平到指定目录根。
function flattenClientOutput(dir) {
  const nestedDir = path.join(dir, 'client');
  if (!fs.existsSync(nestedDir)) return;
  for (const entry of fs.readdirSync(nestedDir, { withFileTypes: true })) {
    const from = path.join(nestedDir, entry.name);
    const to = path.join(dir, entry.name);
    fs.rmSync(to, { recursive: true, force: true });
    fs.renameSync(from, to);
  }
  fs.rmSync(nestedDir, { recursive: true, force: true });
  console.log('[build] 已压平嵌套的 client 目录');
}

// 便携/本地版去掉第三方监控 SDK，避免断网拖慢首屏、避免业务数据外报
function stripExternalTelemetry(dir) {
  const file = path.join(dir, 'index.html');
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

// 构建后自检：assets 里的 JS/CSS 必须存在，index.html 不应再引用外部 CDN
function verifyClientOutput(dir) {
  const indexFile = path.join(dir, 'index.html');
  if (!fs.existsSync(indexFile)) {
    console.error('[build] 自检失败：缺少 index.html');
    process.exit(1);
  }
  const html = fs.readFileSync(indexFile, 'utf8');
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
    const file = path.join(dir, asset.replace(/^\//, ''));
    if (!fs.existsSync(file)) {
      console.error('[build] 自检失败：缺少资源 ' + asset);
      process.exit(1);
    }
  }
  console.log('[build] 自检通过：' + assets.length + ' 个静态资源');
}

try {
  flattenClientOutput(stagingDir);
  stripExternalTelemetry(stagingDir);
  verifyClientOutput(stagingDir);

  // 原子切换：旧的先备份，成功后删除；失败则恢复旧目录
  fs.rmSync(previousDir, { recursive: true, force: true });
  if (fs.existsSync(clientDir)) fs.renameSync(clientDir, previousDir);
  fs.renameSync(stagingDir, clientDir);
  fs.rmSync(previousDir, { recursive: true, force: true });
} catch (error) {
  fs.rmSync(stagingDir, { recursive: true, force: true });
  if (!fs.existsSync(clientDir) && fs.existsSync(previousDir)) {
    fs.renameSync(previousDir, clientDir);
  }
  console.error('[build] 前端构建后处理失败：' + (error && error.message ? error.message : error));
  process.exit(1);
}

console.log('\n[build] 完成');
