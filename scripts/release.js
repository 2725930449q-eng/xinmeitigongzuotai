#!/usr/bin/env node
'use strict';

/**
 * 发布脚本：校验 → 提交 → 打标签 → 推送。
 *
 * 规则见 docs/提交与发布规范.md：
 *   1. VERSION 必须递增，且 windows / mac 两份一致
 *   2. 版本日志.md 必须已有对应版本条目
 *   3. 提交信息 = 一行标题 + 版本日志正文
 *   4. 标签说明 = 版本日志正文
 *
 * 用法：
 *   node scripts/release.js           正常发布
 *   node scripts/release.js --dry-run 只校验并打印，不提交不推送
 *   node scripts/release.js --title "自定义标题"  覆盖自动标题
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const titleIndex = args.indexOf('--title');
const customTitle = titleIndex >= 0 ? args[titleIndex + 1] : '';

function fail(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

function read(file) {
  return fs.readFileSync(path.join(repoRoot, file), 'utf8');
}

function git(gitArgs, options = {}) {
  const result = spawnSync('git', gitArgs, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: options.capture === false ? 'inherit' : 'pipe',
    windowsHide: true,
  });
  return result;
}

// ---------- 1. 读版本 ----------
const versionFiles = [
  'windows/local-workbench/VERSION',
  'mac/local-workbench/VERSION',
];

const versions = versionFiles.map((file) => {
  const full = path.join(repoRoot, file);
  if (!fs.existsSync(full)) fail(`缺少版本文件：${file}`);
  return { file, value: fs.readFileSync(full, 'utf8').trim() };
});

const version = versions[0].value;
const mismatch = versions.filter((v) => v.value !== version);
if (mismatch.length) {
  fail(
    `两份 VERSION 不一致：\n` +
      versions.map((v) => `  ${v.file} = ${v.value}`).join('\n'),
  );
}
if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`VERSION 格式不对：${version}`);

// ---------- 2. 校验版本日志 ----------
const changelogFile = '版本日志.md';
const changelog = read(changelogFile);
const heading = new RegExp(`^## v${version.replace(/\./g, '\\.')}\\s*[—-].*$`, 'm');
const match = changelog.match(heading);
if (!match) {
  fail(
    `版本日志.md 里没有 v${version} 的条目。\n` +
      `请先添加：\n\n## v${version} — ${new Date().toISOString().slice(0, 10)}\n\n### 改动\n- ...\n\n### 验证\n- ...`,
  );
}

const start = match.index;
const rest = changelog.slice(start + match[0].length);
const nextHeading = rest.search(/^## v/m);
const body = (nextHeading >= 0 ? rest.slice(0, nextHeading) : rest).trim();

// ---------- 3. 组装提交信息 ----------
// 标题优先用版本日志里标题下第一段摘要（一句话说明这一版做了什么），
// 没有摘要才退回第一条要点。
const summaryLine = body
  .split('\n')
  .map((line) => line.trim())
  .find((line) => line && !line.startsWith('#') && !line.startsWith('-') && !line.startsWith('```'));
const firstBullet = body.split('\n').find((line) => line.trim().startsWith('- '));
const autoTitle = (summaryLine || (firstBullet || '').replace(/^-\s*/, '') || `发布 v${version}`)
  .replace(/[。；;]$/, '');
const title = (customTitle || autoTitle).slice(0, 60);

const commitMessage = `v${version}: ${title}\n\n${body}\n`;

// ---------- 4. 前置检查 ----------
const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout?.trim();
if (branch !== 'main') {
  console.warn(`! 当前分支是 ${branch}，不是 main`);
}

const dirty = git(['status', '--porcelain']).stdout?.trim();
if (!dirty) {
  console.log(`没有需要提交的改动（VERSION=${version}）。`);
  process.exit(0);
}

const tagExists = git(['rev-parse', '--verify', '--quiet', `refs/tags/v${version}`]).status === 0;
if (tagExists) fail(`标签 v${version} 已存在，请先递增 VERSION`);

console.log('='.repeat(64));
console.log(`版本      v${version}`);
console.log(`分支      ${branch}`);
console.log(`改动文件  ${dirty.split('\n').length} 个`);
console.log('-'.repeat(64));
console.log(commitMessage);
console.log('='.repeat(64));

if (dryRun) {
  console.log('--dry-run：未提交、未打标签、未推送');
  process.exit(0);
}

// ---------- 5. 提交 ----------
if (git(['add', '-A'], { capture: false }).status !== 0) fail('git add 失败');

const msgFile = path.join(repoRoot, '.git', 'RELEASE_MSG.txt');
fs.writeFileSync(msgFile, commitMessage, 'utf8');
const commit = git(['-c', 'core.safecrlf=false', 'commit', '-F', msgFile]);
fs.rmSync(msgFile, { force: true });
if (commit.status !== 0) {
  console.error(commit.stdout, commit.stderr);
  fail('git commit 失败');
}

// ---------- 6. 打标签（说明 = 版本日志正文）----------
const tagFile = path.join(repoRoot, '.git', 'RELEASE_TAG.txt');
fs.writeFileSync(tagFile, `${body}\n`, 'utf8');
const tag = git(['tag', '-a', `v${version}`, '-F', tagFile]);
fs.rmSync(tagFile, { force: true });
if (tag.status !== 0) {
  console.error(tag.stdout, tag.stderr);
  fail('git tag 失败');
}

// ---------- 7. 推送（失败重试）----------
let pushed = false;
for (let i = 1; i <= 4; i += 1) {
  const push = git([
    '-c', 'http.proxy=',
    '-c', 'https.proxy=',
    'push', 'origin', 'main', '--tags',
  ]);
  const output = `${push.stdout || ''}${push.stderr || ''}`;
  if (output.includes('main -> main')) {
    pushed = true;
    console.log(`推送成功（第 ${i} 次）`);
    break;
  }
  console.log(`第 ${i} 次推送失败，重试…`);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
}

if (!pushed) fail('推送失败，请检查网络后执行：git push origin main --tags');

const head = git(['rev-parse', '--short', 'HEAD']).stdout?.trim();
console.log('\n发布完成');
console.log(`  版本  v${version}`);
console.log(`  提交  ${head}`);
console.log(`  标签  v${version}`);
