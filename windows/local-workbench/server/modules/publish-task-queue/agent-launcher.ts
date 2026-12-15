import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { hostname } from 'node:os';

import {
  agentRoot,
  bundledBrowsersPath,
  readAgentPid,
  realProjectRoot,
  resolveAgentPython,
} from './agent-runtime';

/**
 * 发布代理启动器：工作台创建任务后自动拉起本地代理。
 *
 * 两个环境细节必须处理：
 * 1. 代理日志重定向到文件后，Python 默认用 GBK，遇到 emoji 会崩 → 强制 UTF-8。
 * 2. Playwright 启动浏览器会往系统临时目录写文件；受限环境下会 EPERM
 *    → 把 TMP/TEMP 指到项目内目录。
 *
 * Python 解释器来源由 agent-runtime.resolveAgentPython() 决定：
 * 源码部署用 venv，便携版用包内自带的 python/python.exe。
 */
export interface AgentStatus {
  running: boolean;
  pid?: number;
  /** running=false 时说明原因，前端直接展示，不要静默吞掉 */
  error?: string;
}

function readPid(pidFile: string): number | undefined {
  try {
    const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
    return Number.isFinite(pid) && pid > 0 ? pid : undefined;
  } catch {
    return undefined;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function getAgentStatus(): AgentStatus {
  const info = readAgentPid();
  return info.running ? { running: true, pid: info.pid } : { running: false };
}

/** 便携版自带浏览器内核时，让 Playwright 用它，目标机器没装 Chrome 也能发作品 */
function browsersEnv(): Record<string, string> {
  const browsers = bundledBrowsersPath();
  return browsers ? { PLAYWRIGHT_BROWSERS_PATH: browsers } : {};
}

/** 把启动失败原因同时写进登录日志，方便远程机器排查 */
function logLoginFailure(message: string): void {
  try {
    const logsDir = join(agentRoot(), 'logs');
    mkdirSync(logsDir, { recursive: true });
    const line = `[${new Date().toISOString()}] ${message}\n`;
    fs.appendFileSync(join(logsDir, 'login-session.log'), line, 'utf8');
  } catch {
    // 日志写不进去也不能影响接口返回
  }
}

/** 用指定账号+平台的独立 profile 启动一次性登录流程（打开浏览器等扫码）。 */
export function startAccountLogin(accountId: string, platform: string): AgentStatus {
  const root = agentRoot();
  const pythonInfo = resolveAgentPython();
  if (!pythonInfo.path) {
    const error =
      '未找到发布代理的 Python 运行环境（源码部署需要 local-agent-working/venv，便携版需要包内 python/python.exe）。' +
      '请在「账号登录态」页点「环境自检」查看详情。';
    logLoginFailure(error);
    return { running: false, error };
  }

  const tmpDir = join(root, 'logs', 'tmp');
  try {
    mkdirSync(tmpDir, { recursive: true });
  } catch {
    // 已存在
  }
  const loginLog = join(root, 'logs', 'login-session.log');
  logLoginFailure(`启动登录：account=${accountId} platform=${platform} python=${pythonInfo.path}（${pythonInfo.source}）`);

  try {
    const child = spawn(
      pythonInfo.path,
      ['-u', 'local_agent.py', '--login-account', accountId, '--login-platform', platform],
      {
        cwd: root,
        detached: true,
        // 输出写到日志文件，否则失败时完全看不到原因
        stdio: ['ignore', fs.openSync(loginLog, 'a'), fs.openSync(loginLog, 'a')],
        windowsHide: true,
        env: {
          ...process.env,
          ...browsersEnv(),
          PYTHONIOENCODING: 'utf-8',
          PYTHONUTF8: '1',
          TMP: tmpDir,
          TEMP: tmpDir,
          TMPDIR: tmpDir,
        },
      },
    );
    child.unref();
    return { running: true, pid: child.pid };
  } catch (error) {
    const message = `拉起登录进程失败：${error instanceof Error ? error.message : String(error)}`;
    logLoginFailure(message);
    return { running: false, error: message };
  }
}


/** 判断 Chromium 单实例锁归属：none / active / stale */
export function profileLockState(profileDir: string): 'none' | 'active' | 'stale' {
  const lock = join(profileDir, 'SingletonLock');
  let raw = '';
  try {
    const stat = fs.lstatSync(lock);
    if (stat.isSymbolicLink()) raw = fs.readlinkSync(lock);
    else raw = fs.readFileSync(lock, 'utf8').trim();
  } catch {
    return 'none';
  }
  const match = /^(.*)-(\d+)$/.exec(raw);
  if (!match) return 'stale';
  const [, host, pidText] = match;
  if (host && host !== hostname()) return 'stale';
  return isAlive(Number(pidText)) ? 'active' : 'stale';
}

/** 清理失效锁文件（只删 Chromium 锁，不动 Cookie/登录数据） */
export function clearProfileLocks(profileDir: string): void {
  for (const name of ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'lockfile']) {
    try {
      fs.rmSync(join(profileDir, name), { force: true });
    } catch {
      // 清理失败交给 Python 再试
    }
  }
}

/**
 * 用账号独立浏览器配置打开平台后台（抖音创作者中心 / 视频号助手）。
 * 同一 profile 已被占用时直接拒绝，避免两个 Chromium 抢目录踢掉登录态。
 */
export function openAccountDashboard(accountId: string, platform: string): AgentStatus {
  if (!/^[0-9a-fA-F-]{8,64}$/.test(accountId)) {
    return { running: false, error: '账号 ID 不合法' };
  }
  if (platform !== 'douyin' && platform !== 'shipinhao') {
    return { running: false, error: '平台参数不合法' };
  }
  const root = agentRoot();
  const pythonInfo = resolveAgentPython();
  if (!pythonInfo.path) {
    return {
      running: false,
      error: '未找到发布代理的 Python 运行环境，请先在「账号登录态」页点「环境自检」查看详情。',
    };
  }

  // 与 local_agent.py 的 _profile_dir 保持一致：视频号内部平台名是 sph
  const internalPlatform = platform === 'shipinhao' ? 'sph' : 'douyin';
  const safeAccount = accountId.replace(/[/\\]/g, '_');
  const profileDir = join(root, 'browser_profiles', safeAccount, internalPlatform);
  const lockState = profileLockState(profileDir);
  if (lockState === 'active') {
    return {
      running: false,
      error: '该账号的后台窗口或发布任务正在使用浏览器配置，请先关闭已打开的窗口或等待任务完成后再试。',
    };
  }
  if (lockState === 'stale') clearProfileLocks(profileDir);

  const tmpDir = join(root, 'logs', 'tmp');
  try {
    mkdirSync(tmpDir, { recursive: true });
  } catch {
    // ignore
  }
  const logFile = join(root, 'logs', 'dashboard-session.log');
  logLoginFailure(`打开后台：account=${accountId} platform=${platform} python=${pythonInfo.path}（${pythonInfo.source}）`);
  try {
    const child = spawn(
      pythonInfo.path,
      [
        '-u',
        'local_agent.py',
        '--open-dashboard',
        accountId,
        '--dashboard-platform',
        internalPlatform,
      ],
      {
        cwd: root,
        detached: true,
        stdio: ['ignore', fs.openSync(logFile, 'a'), fs.openSync(logFile, 'a')],
        windowsHide: true,
        env: {
          ...process.env,
          ...browsersEnv(),
          PYTHONIOENCODING: 'utf-8',
          PYTHONUTF8: '1',
          TMP: tmpDir,
          TEMP: tmpDir,
          TMPDIR: tmpDir,
        },
      },
    );
    child.unref();
    return { running: true, pid: child.pid };
  } catch (error) {
    const message = `打开后台窗口失败：${error instanceof Error ? error.message : String(error)}`;
    logLoginFailure(message);
    return { running: false, error: message };
  }
}

/** 幂等：已在运行则直接返回，不会重复拉起。 */
export function ensureAgentRunning(): AgentStatus {
  const status = getAgentStatus();
  if (status.running) return status;

  const root = agentRoot();
  const supervisor = join(root, 'scripts', 'supervise-agent.js');
  if (!fs.existsSync(supervisor)) {
    return {
      running: false,
      error: `发布代理启动脚本不存在：${supervisor}（部署包不完整？）`,
    };
  }

  const pythonInfo = resolveAgentPython();
  if (!pythonInfo.path) {
    return {
      running: false,
      error:
        '未找到发布代理的 Python 运行环境（源码部署需要 local-agent-working/venv，便携版需要包内 python/python.exe）。',
    };
  }

  const tmpDir = join(root, 'logs', 'tmp');
  try {
    mkdirSync(tmpDir, { recursive: true });
  } catch {
    // 目录已存在或无权限，交给子进程自己报错
  }

  try {
    const child = spawn(process.execPath, [supervisor], {
      cwd: root,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        ...browsersEnv(),
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
        TMP: tmpDir,
        TEMP: tmpDir,
        // 便携版把 Python 放在部署根目录，交给 supervise-agent.js 直接用
        LIANGCE_AGENT_PYTHON: pythonInfo.path,
      },
    });
    child.unref();
  } catch (error) {
    return {
      running: false,
      error: `拉起发布代理失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const now = getAgentStatus();
  return now.running
    ? now
    : { running: false, error: '发布代理已启动但未就绪，看 logs/agent-supervisor.log' };
}

/** 兼容旧调用方：真实项目目录 */
export { realProjectRoot };
