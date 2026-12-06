/**
 * 安装时挂上仓库自带的 git hooks。
 * 用 Node 实现，避免 Windows 上没有 chmod / git 时 npm install 直接失败。
 */
const { execFileSync } = require('node:child_process');
const { existsSync, chmodSync } = require('node:fs');
const { join } = require('node:path');

try {
  const hook = join(process.cwd(), '.githooks', 'pre-commit');
  if (existsSync(hook)) {
    try {
      chmodSync(hook, 0o755);
    } catch {
      // Windows 不需要可执行位
    }
  }
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
} catch {
  // 不是 git 仓库或没有 git：跳过，不影响安装
}
