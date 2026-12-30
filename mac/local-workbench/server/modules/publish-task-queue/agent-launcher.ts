import { spawn, execFile } from 'node:child_process';

export function probeLogin(id: string, platform: string, expected: string) {
  const python = resolveAgentPython().path;
  return new Promise<{status: 'logged_in' | 'pending_qr' | 'unknown' | 'busy' | 'error'; remark: string}>((ok) => {
    const report = (remark: string) => ok({status: 'error', remark});
    if (!python) return report('未找到代理环境');
    const child = execFile(python, ['-B', 'refresh_login.py', id, platform], {
      cwd: agentRoot(), timeout: 90000, windowsHide: true,
      env: { ...process.env, ...browsersEnv(), PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    }, (err, stdout, stderr) => {
      if (err) {
        const kind = stderr.trim().split('\n').pop()?.match(/^([A-Za-z]{1,40}Error):/)?.[1];
        return report(err.killed ? '后台检测超时' : `代理检测失败：${kind || '请检查代理环境'}`);
      }
      try {
        const result = JSON.parse(stdout);
        if (!['logged_in','pending_qr','unknown','busy','error'].includes(result.status) || typeof result.remark !== 'string') throw new Error();
        ok(result);
      } catch { report('检测结果无效'); }
    });
    child.stdin?.on('error', () => report('检测进程通信中断'));
    child.stdin?.end(JSON.stringify(expected));
  });
}

export async function clearAccountProfiles(id: string, platform: string): Promise<boolean> {
  const python = resolveAgentPython().path;
  if (!python || process.platform !== 'darwin') return false;
  return new Promise(resolve => {
    execFile(python, ['-B', '-m', 'agent.browser_profile', '--clear-confirmed', id, platform],
      {cwd: agentRoot(), timeout: 30000}, (error, stdout) => {
        resolve(!error && stdout.trim() === 'cleared');
      });
  });
}
import * as fs from 'node:fs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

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

  let loginFd: number | undefined;
  try {
    loginFd = fs.openSync(loginLog, 'a');
    const child = spawn(
      pythonInfo.path,
      ['-u', 'local_agent.py', '--login-account', accountId, '--login-platform', platform],
      {
        cwd: root,
        detached: true,
        // 输出写到日志文件，否则失败时完全看不到原因
        stdio: ['ignore', loginFd, loginFd],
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
    child.once('error', error => logLoginFailure(`浏览器子进程异常：${error.name}`));
    child.once('exit', (code, signal) => logLoginFailure(`浏览器子进程退出 pid=${child.pid} code=${code} signal=${signal}`));
    child.unref();
    return { running: true, pid: child.pid };
  } catch (error) {
    const message = `拉起登录进程失败：${error instanceof Error ? error.message : String(error)}`;
    logLoginFailure(message);
    return { running: false, error: message };
  } finally {
    if (loginFd !== undefined) fs.closeSync(loginFd);
  }
}

const ACCOUNT_ID_PATTERN = /^[0-9a-fA-F-]{8,64}$/;
const ALLOWED_DASHBOARD_PLATFORMS = new Set(['douyin', 'shipinhao', 'sph']);

/** 用指定账号+平台的独立 profile 打开对应平台创作者后台（不自动关闭）。 */
export function openAccountDashboard(accountId: string, platform: string): AgentStatus {
  if (!ACCOUNT_ID_PATTERN.test(accountId)) {
    const error = '账号 ID 不合法';
    logLoginFailure(`打开后台失败：${error}（account=${accountId}）`);
    return { running: false, error };
  }
  if (!ALLOWED_DASHBOARD_PLATFORMS.has(platform)) {
    const error = `不支持的平台：${platform}`;
    logLoginFailure(`打开后台失败：${error}（account=${accountId}）`);
    return { running: false, error };
  }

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
  logLoginFailure(
    `打开后台：account=${accountId} platform=${platform} python=${pythonInfo.path}（${pythonInfo.source}）`,
  );

  let logFd: number | undefined;
  try {
    logFd = fs.openSync(loginLog, 'a');
    const child = spawn(
      pythonInfo.path,
      [
        '-u',
        'local_agent.py',
        '--open-dashboard',
        '--login-account',
        accountId,
        '--login-platform',
        platform,
      ],
      {
        cwd: root,
        detached: true,
        stdio: ['ignore', logFd, logFd],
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
    child.once('error', error => logLoginFailure(`浏览器子进程异常：${error.name}`));
    child.once('exit', (code, signal) => logLoginFailure(`浏览器子进程退出 pid=${child.pid} code=${code} signal=${signal}`));
    child.unref();
    return { running: true, pid: child.pid };
  } catch (error) {
    const message = `拉起后台浏览器失败：${error instanceof Error ? error.message : String(error)}`;
    logLoginFailure(message);
    return { running: false, error: message };
  } finally {
    if (logFd !== undefined) {
      try {
        fs.closeSync(logFd);
      } catch {
        // 忽略关闭日志句柄失败
      }
    }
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
