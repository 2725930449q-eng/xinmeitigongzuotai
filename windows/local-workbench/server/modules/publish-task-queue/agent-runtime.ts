import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

/**
 * 部署形态探测与运行环境解析。
 *
 * 工作台有两种部署形态，目录结构不同，但都要能找到 Python 和 Chrome：
 *
 * 1) 源码部署（本机开发/安装版）
 *    <root>/local-workbench
 *    <root>/local-agent-working/venv/Scripts/python.exe
 *
 * 2) 便携版（解压即用包）
 *    <root>/app/local-workbench
 *    <root>/app/local-agent-working
 *    <root>/python/python.exe     ← 自带 Python，没有 venv
 */

export interface PythonInfo {
  path: string | null;
  source: 'venv' | 'portable' | 'none';
  exists: boolean;
}

export interface ChromeInfo {
  path: string | null;
  source: 'common' | 'registry' | 'path' | 'none';
}

/** 工作台真实目录（通过英文联接目录启动时 cwd 是链接路径，必须解析回真实路径） */
export function realProjectRoot(): string {
  try {
    return realpathSync(process.cwd());
  } catch {
    return process.cwd();
  }
}

/** 发布代理目录（local-workbench 的兄弟目录） */
export function agentRoot(): string {
  return resolve(realProjectRoot(), '..', 'local-agent-working');
}

/** 部署根目录：源码部署 = <root>；便携版 = <root>（agent 在 app/ 下，再上两层） */
export function deploymentRoot(): string {
  const parent = resolve(agentRoot(), '..');
  // 便携版结构是 <root>/app/local-agent-working，上两层才是部署根
  return parent.endsWith(`${sep}app`) ? resolve(parent, '..') : parent;
}

/**
 * 找发布代理要用的 Python：
 * 1. 源码部署的 venv
 * 2. 便携版自带的 python/python.exe
 */
export function resolveAgentPython(): PythonInfo {
  const candidates: { path: string; source: 'venv' | 'portable' }[] =
    process.platform === 'win32'
      ? [
          { path: join(agentRoot(), 'venv', 'Scripts', 'python.exe'), source: 'venv' },
          { path: join(deploymentRoot(), 'python', 'python.exe'), source: 'portable' },
        ]
      : [
          { path: join(agentRoot(), 'venv', 'bin', 'python3'), source: 'venv' },
          { path: join(agentRoot(), 'venv', 'bin', 'python'), source: 'venv' },
          { path: join(deploymentRoot(), 'python', 'bin', 'python3'), source: 'portable' },
        ];
  for (const candidate of candidates) {
    if (existsSync(candidate.path)) {
      return { path: candidate.path, source: candidate.source, exists: true };
    }
  }
  return { path: null, source: 'none', exists: false };
}

/**
 * 找系统 Chrome：Playwright 用 channel="chrome" 启动，目标机器必须装了 Chrome。
 * 先看常见安装路径，再查注册表 App Paths，最后看 PATH。
 */
export function findChrome(): ChromeInfo {
  // macOS：Chrome 固定在 Applications 里，没有注册表
  if (process.platform === 'darwin') {
    const macCandidates = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      join(process.env.HOME ?? '', 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'),
    ];
    for (const candidate of macCandidates) {
      if (existsSync(candidate)) return { path: candidate, source: 'common' };
    }
  }

  const roots = [
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.LOCALAPPDATA,
  ].filter((item): item is string => Boolean(item));

  for (const root of roots) {
    const candidate = join(root, 'Google', 'Chrome', 'Application', 'chrome.exe');
    if (existsSync(candidate)) return { path: candidate, source: 'common' };
  }

  if (process.platform === 'win32') {
    try {
      const output = execFileSync(
        'reg',
        [
          'query',
          'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe',
          '/ve',
        ],
        { encoding: 'utf8', windowsHide: true, timeout: 5000 },
      );
      const match = /REG_SZ\s+(.+\.exe)/i.exec(output);
      const path = match?.[1]?.trim();
      if (path && existsSync(path)) return { path, source: 'registry' };
    } catch {
      // 注册表里没有
    }
  }

  try {
    const output = execFileSync(process.platform === 'win32' ? 'where' : 'which', [process.platform === 'win32' ? 'chrome.exe' : 'chrome'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
    });
    const first = output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    if (first && existsSync(first)) return { path: first, source: 'path' };
  } catch {
    // PATH 里也没有
  }

  return { path: null, source: 'none' };
}

/**
 * 便携版内置浏览器目录（解压包里的 browsers/）。
 * 设置 PLAYWRIGHT_BROWSERS_PATH 后，发布代理在没装 Chrome 的电脑上也能用自带 Chromium。
 */
export function bundledBrowsersPath(): string | null {
  const candidate = join(deploymentRoot(), 'browsers');
  return existsSync(candidate) ? candidate : null;
}

export interface AgentPidInfo {
  pid?: number;
  running: boolean;
  /** pid 文件来源：supervisor = 源码部署代理自己写的；launcher = 便携版启动器写的 */
  source?: 'supervisor' | 'launcher';
  file?: string;
}

/**
 * 读代理 pid 并确认进程还在。
 *
 * 两种部署写入位置不同，都要认：
 * - 源码部署：local-agent-working/logs/agent.pid（supervise-agent.js 写）
 * - 便携版：<部署根>/data/agent.pid（scripts-portable/launcher.js 写）
 */
export function readAgentPid(): AgentPidInfo {
  const candidates: { file: string; source: 'supervisor' | 'launcher' }[] = [
    { file: join(agentRoot(), 'logs', 'agent.pid'), source: 'supervisor' },
    { file: join(deploymentRoot(), 'data', 'agent.pid'), source: 'launcher' },
  ];

  for (const candidate of candidates) {
    try {
      const pid = Number(readFileSync(candidate.file, 'utf8').trim());
      if (!Number.isFinite(pid) || pid <= 0) continue;
      process.kill(pid, 0);
      return { pid, running: true, source: candidate.source, file: candidate.file };
    } catch {
      // 文件不存在或进程已退出，继续看下一个
    }
  }
  return { running: false };
}

/** 环境自检：排查"点了登录没反应 / 发布不动"用，结果直接返回给页面 */
export function inspectAgentEnvironment() {
  const python = resolveAgentPython();
  const chrome = findChrome();
  const agent = readAgentPid();
  return {
    deploymentRoot: deploymentRoot(),
    projectRoot: realProjectRoot(),
    agentRoot: agentRoot(),
    layout: python.source === 'portable' ? 'portable' : 'source',
    python,
    chrome,
    agent,
    node: { execPath: process.execPath },
    browsers: {
      path: bundledBrowsersPath(),
      envVar: 'PLAYWRIGHT_BROWSERS_PATH',
    },
    logs: {
      login: join(agentRoot(), 'logs', 'login-session.log'),
      supervisor: join(agentRoot(), 'logs', 'agent-supervisor.log'),
      pid: join(agentRoot(), 'logs', 'agent.pid'),
    },
  };
}
