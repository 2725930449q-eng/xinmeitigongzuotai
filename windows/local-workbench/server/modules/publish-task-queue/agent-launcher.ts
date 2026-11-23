import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import * as fs from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * 真实项目目录。工作台可能通过英文联接目录（C:\liangce-workbench）启动，
 * 此时 process.cwd() 是联接路径，往上找 ../local-agent-working 会落到错误位置，
 * 必须先用 realpath 解析回真实路径。
 */
export function realProjectRoot(): string {
  try {
    return realpathSync(process.cwd());
  } catch {
    return process.cwd();
  }
}

/**
 * 发布代理启动器：工作台创建任务后自动拉起本地代理。
 *
 * 两个环境细节必须处理：
 * 1. 代理日志重定向到文件后，Python 默认用 GBK，遇到 emoji 会崩 → 强制 UTF-8。
 * 2. Playwright 启动浏览器会往系统临时目录写文件；受限环境下会 EPERM
 *    → 把 TMP/TEMP 指到项目内目录。
 */
export interface AgentStatus {
  running: boolean;
  pid?: number;
}

function agentRoot(): string {
  return resolve(realProjectRoot(), '..', 'local-agent-working');
}

function readPid(pidFile: string): number | undefined {
  try {
    const pid = Number(readFileSync(pidFile, 'utf8').trim());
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
  const pidFile = join(agentRoot(), 'logs', 'agent.pid');
  const pid = readPid(pidFile);
  if (pid && isAlive(pid)) return { running: true, pid };
  return { running: false };
}

/** 用指定账号+平台的独立 profile 启动一次性登录流程（打开浏览器等扫码）。 */
export function startAccountLogin(accountId: string, platform: string): AgentStatus {
  const root = agentRoot();
  const python = join(root, 'venv', 'Scripts', 'python.exe');
  if (!existsSync(python)) return { running: false };

  const tmpDir = join(root, 'logs', 'tmp');
  try {
    mkdirSync(tmpDir, { recursive: true });
  } catch {
    // 已存在
  }
  const loginLog = join(root, 'logs', 'login-session.log');

  try {
    const child = spawn(
      python,
      ['-u', 'local_agent.py', '--login-account', accountId, '--login-platform', platform],
      {
        cwd: root,
        detached: true,
        // 输出写到日志文件，否则失败时完全看不到原因
        stdio: ['ignore', fs.openSync(loginLog, 'a'), fs.openSync(loginLog, 'a')],
        windowsHide: true,
        env: {
          ...process.env,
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
  } catch {
    return { running: false };
  }
}

/** 幂等：已在运行则直接返回，不会重复拉起。 */
export function ensureAgentRunning(): AgentStatus {
  const status = getAgentStatus();
  if (status.running) return status;

  const root = agentRoot();
  const supervisor = join(root, 'scripts', 'supervise-agent.js');
  if (!existsSync(supervisor)) {
    return { running: false };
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
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
        TMP: tmpDir,
        TEMP: tmpDir,
      },
    });
    child.unref();
  } catch {
    return { running: false };
  }

  return getAgentStatus();
}
