import { spawn, execFile } from 'node:child_process';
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
    child.once('error', (e) => logLoginFailure(`窗口启动失败：${e.name}`));
    child.once('exit', (code) => { if (code) logLoginFailure(`账号窗口已退出：${code}`); });
    child.unref();
    return { running: true, pid: child.pid };
  } catch (error) {
    const message = `拉起登录进程失败：${error instanceof Error ? error.message : String(error)}`;
    logLoginFailure(message);
    return { running: false, error: message };
  }
}


export type LoginProbe = {
  status: 'logged_in' | 'pending_qr' | 'unknown' | 'busy' | 'cleared' | 'available';
  remark: string;
  inconclusive?: boolean;
};

export function probeLogin(id: string, platform: string, expected: string, clear: boolean | 'check' = false): Promise<LoginProbe> {
  const root = agentRoot();
  const python = resolveAgentPython().path;
  const failed = (remark: string): LoginProbe => ({ status: 'unknown', remark, inconclusive: true });
  if (!python) return Promise.resolve(failed('未找到代理 Python，请运行环境自检'));
  return new Promise((resolve) => {
    const args = ['-B', 'refresh_login.py', id, platform];
    if (clear === 'check') args.push('--check-only');
    else if (clear) args.push('--clear');
    const proc = execFile(python, args, {
      cwd: root, windowsHide: true, timeout: 90000, maxBuffer: 256 * 1024, encoding: 'utf8',
      env: { ...process.env, ...browsersEnv(), PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    }, (error, stdout, stderr) => {
      if (error) {
        // Only expose the exception class, not paths, remote responses or credentials.
        const kind = stderr.trim().split(/\r?\n/).pop()?.match(/^[\w.]+(?:Error|Exception)\b/)?.[0];
        resolve(failed(error.killed ? '后台检测超时，请关闭后台窗口后重试' : `代理启动或运行失败：${kind || error.code || '请检查环境'}`));
        return;
      }
      try {
        const result = JSON.parse(stdout);
        const valid = clear === 'check' ? ['available', 'busy', 'unknown'] : clear ? ['cleared', 'busy', 'unknown'] : ['logged_in', 'pending_qr', 'unknown', 'busy'];
        if (valid.includes(result.status) && typeof result.remark === 'string' && result.remark.length <= 500
            && (result.inconclusive === undefined || typeof result.inconclusive === 'boolean')) {
          resolve(result);
          return;
        }
      } catch { /* malformed response: keep the previous detection */ }
      resolve(failed('检测结果无法解析，已保留上次状态'));
    });
    proc.stdin?.on('error', () => { /* execFile callback reports startup failure */ });
    proc.stdin?.end(JSON.stringify({ expected }));
  });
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
    child.once('error', (e) => logLoginFailure(`窗口启动失败：${e.name}`));
    child.once('exit', (code) => { if (code) logLoginFailure(`账号窗口已退出：${code}`); });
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
