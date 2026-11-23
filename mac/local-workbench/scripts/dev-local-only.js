#!/usr/bin/env node
'use strict';

// 单人本地开发入口：不执行妙搭 env pull、skills sync 或 action-plugin 初始化。
// 所有改造都只发生在 local-workbench 副本，cloud-workbench 保持为基线。
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
process.chdir(projectRoot);

// 环境变量优先；随后 .env.local、.env。只读，不覆盖用户的凭据文件。
require('./local-readiness.cjs').loadLocalEnv();
// Windows 环境优先使用 Tailwind Oxide WASI，避免原生 .node 加载限制。
if (!process.env.NAPI_RS_FORCE_WASI) process.env.NAPI_RS_FORCE_WASI = 'true';

const nodePath = process.execPath;
const nestCli = path.join(projectRoot, 'node_modules', '@nestjs', 'cli', 'bin', 'nest.js');
const viteCli = path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js');
// 不通过 cmd.exe 拼接命令，避免 Windows 中文目录与双引号被二次解析。
process.env.SERVER_HOST ||= '127.0.0.1';
process.env.PATH = `${path.dirname(nodePath)}${path.delimiter}${process.env.PATH || ''}`;
// 先检查数据库；不可用时仅尝试启动已经初始化好的本机集群，不改表或重建数据。
const ready = spawnSync(nodePath, [path.join(__dirname, 'local-readiness.cjs'), '--start'], { cwd: projectRoot, stdio: 'inherit', env: process.env });
if (ready.status !== 0) process.exit(ready.status || 1);

// 数据库迁移：新机器首次会自动建表；升级时只执行新增的迁移。
// 迁移只做「加法」，不会删除或修改已有数据。
const migrated = spawnSync(nodePath, [path.join(__dirname, 'run-migrations.js')], {
  cwd: projectRoot,
  stdio: 'inherit',
  env: process.env,
});
if (migrated.status !== 0) {
  process.stderr.write('[dev-local-only] 数据库迁移失败，已停止启动\n');
  process.exit(migrated.status || 1);
}
// Nest watch 在 Windows 上经 shell 拼接可能无法启动；先编译，再直接启动入口。
// 源码未变时跳过编译，重启从约 90 秒缩短到 30 秒左右。
const fs = require('node:fs');
function newestMtime(dir) {
  let newest = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      newest = Math.max(newest, newestMtime(full));
    } else if (entry.name.endsWith('.ts')) {
      newest = Math.max(newest, fs.statSync(full).mtimeMs);
    }
  }
  return newest;
}
const distEntry = path.join(projectRoot, 'dist', 'server', 'main.js');
const stampFile = path.join(projectRoot, 'dist', '.build-stamp');
const sourceMtime = Math.max(newestMtime(path.join(projectRoot, 'server')), newestMtime(path.join(projectRoot, 'shared')));
// 不能用「main.js 的 mtime」判断：tsc 增量编译时内容没变就不重写文件，
// mtime 会一直落后于源码，导致每次都重新编译。
// 改为构建成功后写时间戳，与源码最新修改时间比较。
let stamp = 0;
try {
  stamp = Number(fs.readFileSync(stampFile, 'utf8').trim()) || 0;
} catch {
  stamp = 0;
}
const needsBuild = !fs.existsSync(distEntry) || stamp < sourceMtime;
if (needsBuild) {
  const build = spawnSync(nodePath, [nestCli, 'build'], { cwd: projectRoot, stdio: 'inherit', env: process.env });
  if (build.status !== 0) process.exit(build.status || 1);
  try {
    fs.writeFileSync(stampFile, String(sourceMtime));
  } catch {
    // 写不了时间戳只会导致下次多编译一次，不影响启动
  }
} else {
  console.log('[local] 服务端产物已是最新，跳过编译');
}
const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  }
  process.exitCode = code;
}
for (const args of [
  [path.join(projectRoot, 'dist', 'server', 'main.js')],
  [viteCli, '--config', path.join(projectRoot, 'vite.config.ts'), '--host', '127.0.0.1'],
]) {
  const child = spawn(nodePath, args, {
    cwd: projectRoot, stdio: 'inherit', env: process.env, shell: false,
  });
  children.push(child);
  child.on('error', error => {
    console.error('[dev-local-only]', error.message);
    stop(1);
  });
  child.on('exit', code => stop(code ?? 1));
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
