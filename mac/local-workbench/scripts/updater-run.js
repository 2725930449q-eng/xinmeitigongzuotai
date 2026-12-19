#!/usr/bin/env node
'use strict';

/**
 * 升级执行脚本（后台运行，不阻塞服务）。
 *
 * 流程：
 *   1. 备份数据库
 *   2. git 切到目标 tag
 *   3. 安装依赖
 *   4. 构建前后端
 *   5. 执行数据库迁移（只做加法）
 *   6. 清除升级标记，交给守护进程重启新代码
 *
 * 任何一步失败：回滚到升级前的 commit，清标记，写失败原因。
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const targetTag = process.argv[2] || '';
const repoRoot = process.env.LC_REPO_ROOT || '';
const workbenchRoot = process.env.LC_WORKBENCH_ROOT || process.cwd();
const nodeBin = process.execPath;

const logDir = path.join(workbenchRoot, 'logs');
const statePath = path.join(logDir, 'updater-state.json');
const flagPath = path.join(logDir, '.upgrading');
const backupDir = path.join(workbenchRoot, 'data', 'backup');

function log(message) {
  const line = `[updater ${new Date().toLocaleTimeString('zh-CN')}] ${message}`;
  process.stdout.write(line + '\n');
  try {
    fs.appendFileSync(path.join(logDir, 'updater.log'), line + '\n');
  } catch {
    /* 日志失败不影响升级 */
  }
}

function writeState(patch) {
  try {
    fs.mkdirSync(logDir, { recursive: true });
    let current = {};
    try {
      current = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    } catch {
      current = {};
    }
    fs.writeFileSync(statePath, JSON.stringify({ ...current, ...patch }, null, 2), 'utf8');
  } catch {
    /* 忽略 */
  }
}

function run(command, args, options = {}) {
  log(`执行 ${command} ${args.join(' ')}`);
  return execFileSync(command, args, {
    cwd: options.cwd || workbenchRoot,
    stdio: 'pipe',
    timeout: options.timeout || 15 * 60 * 1000,
    windowsHide: true,
    env: process.env,
    encoding: 'utf8',
  });
}

function backupDatabase() {
  const url = process.env.DATABASE_URL || '';
  if (!url) {
    log('未配置 DATABASE_URL，跳过数据库备份');
    return '';
  }
  try {
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const file = path.join(backupDir, `pre-upgrade-${stamp}.sql`);
    const pgDump = process.env.PG_DUMP_PATH || 'pg_dump';
    // --clean --if-exists：迁移可能已经建了新表/新列，回滚 psql 时先删后建才不会因对象已存在报错
    run(
      pgDump,
      ['--no-owner', '--no-privileges', '--clean', '--if-exists', '-f', file, url],
      { timeout: 10 * 60 * 1000 },
    );
    log(`数据库已备份：${file}`);
    return file;
  } catch (error) {
    // 审计 A-10：备份失败必须中止升级，否则迁移出问题无法回退
    throw new Error(`数据库备份失败，已中止升级：${error.message}`);
  }
}

function main() {
  if (!targetTag) throw new Error('缺少目标版本号');
  if (!repoRoot) throw new Error('找不到 git 仓库，无法升级');

  const beforeCommit = run('git', ['rev-parse', 'HEAD'], { cwd: repoRoot }).trim();
  log(`升级前 commit：${beforeCommit}，目标：${targetTag}`);
  writeState({ lastUpgradeResult: '进行中', message: `正在升级到 ${targetTag}` });

  const backupFile = backupDatabase();

  try {
    run('git', ['fetch', '--tags', '--prune'], { cwd: repoRoot });
    run('git', ['checkout', '--force', targetTag], { cwd: repoRoot });
    log('代码已切换到目标版本');

    const hasLock = fs.existsSync(path.join(workbenchRoot, 'package-lock.json'));
    // 没有 lockfile 时 npm ci 必定失败，退回 npm install；有 lockfile 仍用 ci 保证可复现
    const installArgs = hasLock ? ['ci'] : ['install', '--no-audit', '--no-fund'];
    run('npm', installArgs, {
      cwd: workbenchRoot,
      timeout: 30 * 60 * 1000,
    }).toString();
    log(`依赖安装完成（npm ${installArgs[0]}）`);

    run('npm', ['run', 'build:server'], { cwd: workbenchRoot, timeout: 20 * 60 * 1000 });
    run('npm', ['run', 'build:client'], { cwd: workbenchRoot, timeout: 20 * 60 * 1000 });
    log('构建完成');

    const migrated = run(nodeBin, [path.join(workbenchRoot, 'scripts', 'run-migrations.js')], {
      cwd: workbenchRoot,
      timeout: 10 * 60 * 1000,
    });
    log(migrated.trim() || '迁移完成');

    fs.rmSync(flagPath, { force: true });
    writeState({
      lastUpgradeResult: `成功：已升级到 ${targetTag}`,
      message: '',
      latestVersion: targetTag.replace(/^v/, ''),
      upgradedAt: new Date().toISOString(),
    });
    log('升级完成，等待守护进程重启服务');
  } catch (error) {
    const reason = error && error.message ? error.message : String(error);
    log(`升级失败：${reason}`);
    try {
      run('git', ['checkout', '--force', beforeCommit], { cwd: repoRoot });
      log('已回滚代码到升级前版本');
    } catch (rollbackError) {
      log(`回滚失败：${rollbackError.message}`);
    }
    // 审计 A-10：迁移可能已经动过表结构，用升级前备份恢复数据库
    if (backupFile && fs.existsSync(backupFile)) {
      try {
        const psql = process.env.PSQL_PATH || 'psql';
        run(psql, ['-v', 'ON_ERROR_STOP=1', '-f', backupFile, process.env.DATABASE_URL || ''], {
          timeout: 10 * 60 * 1000,
        });
        log(`数据库已回滚到备份：${backupFile}`);
      } catch (dbError) {
        log(`数据库回滚失败（请人工用 ${backupFile} 恢复）：${dbError.message}`);
      }
    }
    fs.rmSync(flagPath, { force: true });
    writeState({ lastUpgradeResult: `失败：${reason}`, message: reason });
  }
}

try {
  main();
} catch (fatal) {
  log(`致命错误：${fatal.message}`);
  fs.rmSync(flagPath, { force: true });
  writeState({ lastUpgradeResult: `失败：${fatal.message}`, message: fatal.message });
  process.exit(1);
}
