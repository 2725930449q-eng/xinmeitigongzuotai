#!/usr/bin/env node
'use strict';

/**
 * 发版前检查（审计 B-10）：类型 + lint + 核心测试一次跑完。
 * 用法：node scripts/release-check.js
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const root = path.join(__dirname, '..');
const node = process.execPath;

const steps = [
  ['客户端类型检查', [path.join(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '--project', 'tsconfig.app.json']],
  ['服务端类型检查', [path.join(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '--project', 'tsconfig.node.json']],
  ['ESLint', [path.join(root, 'node_modules/eslint/bin/eslint.js'), '.', '--quiet']],
  ['创作依据与阶段二守卫测试', [path.join(root, 'scripts/test-plan-boundaries.cjs')]],
  ['阶段二隔离行为测试', [path.join(root, 'scripts/test-stage2-isolated.cjs')]],
  ['AI 设置测试', [path.join(root, 'scripts/test-ai-settings.cjs')]],
  ['AI 契约测试', [path.join(root, 'scripts/test-ai-contracts.cjs')]],
];

let failed = 0;
for (const [name, args] of steps) {
  process.stdout.write(`\n=== ${name} ===\n`);
  try {
    execFileSync(node, args, { cwd: root, stdio: 'inherit', timeout: 10 * 60 * 1000 });
    process.stdout.write(`✅ ${name} 通过\n`);
  } catch {
    failed += 1;
    process.stdout.write(`❌ ${name} 失败\n`);
  }
}

if (failed > 0) {
  process.stdout.write(`\n发版检查未通过：${failed} 项失败\n`);
  process.exit(1);
}
process.stdout.write('\n发版检查全部通过\n');
