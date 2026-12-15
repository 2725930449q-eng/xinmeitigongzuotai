import { Injectable, Logger } from '@nestjs/common';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface UpdaterStatus {
  /** 当前版本号，例如 1.1.0 */
  currentVersion: string;
  /** GitHub 上最新版本号，未检查到则为空 */
  latestVersion: string;
  /** 是否有更新 */
  updateAvailable: boolean;
  /** 是否找到了 git 仓库（只有从 GitHub clone 的目录才有） */
  enabled: boolean;
  /** 是否正在升级 */
  upgrading: boolean;
  /** 升级/检查的说明文字 */
  message: string;
  /** 最近一次检查时间 */
  checkedAt: string | null;
  /** 升级前的准备时间等 */
  lastUpgradeAt: string | null;
  lastUpgradeResult: string;
}

/** 比较两个语义化版本，返回 1 / 0 / -1 */
function compareVersion(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split('.').map((n) => Number(n) || 0);
  const pb = b.replace(/^v/, '').split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

@Injectable()
export class UpdaterService {
  private readonly logger = new Logger(UpdaterService.name);
  private cachedLatest = '';
  private checkedAt: string | null = null;
  /** 内存互斥锁：防止前端连点触发并发升级 */
  private upgradingLock = false;

  /** 工作台目录（local-workbench） */
  private workbenchRoot(): string {
    return process.cwd();
  }

  /** 仓库根目录：向上找 .git；本地开发目录没有 .git 时返回空 */
  private repoRoot(): string {
    let dir = this.workbenchRoot();
    for (let i = 0; i < 6; i += 1) {
      if (existsSync(join(dir, '.git'))) return dir;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return '';
  }

  private statePath(): string {
    return join(this.workbenchRoot(), 'logs', 'updater-state.json');
  }

  private flagPath(): string {
    return join(this.workbenchRoot(), 'logs', '.upgrading');
  }

  readCurrentVersion(): string {
    try {
      return readFileSync(join(this.workbenchRoot(), 'VERSION'), 'utf8').trim();
    } catch {
      return '0.0.0';
    }
  }

  private readState(): Record<string, unknown> {
    try {
      return JSON.parse(readFileSync(this.statePath(), 'utf8')) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  private writeState(patch: Record<string, unknown>): void {
    const dir = join(this.workbenchRoot(), 'logs');
    mkdirSync(dir, { recursive: true });
    const next = { ...this.readState(), ...patch };
    writeFileSync(this.statePath(), JSON.stringify(next, null, 2), 'utf8');
  }

  /** 查询 GitHub 最新 tag（需要 access token 才能查私有库时由 git 凭据处理） */
  gitFetchTags(): string[] {
    const repo = this.repoRoot();
    if (!repo) return [];
    try {
      execFileSync('git', ['fetch', '--tags', '--prune', '--quiet'], {
        cwd: repo,
        timeout: 60_000,
        windowsHide: true,
        stdio: 'pipe',
      });
      const out = execFileSync('git', ['tag', '--list', 'v*', '--sort=-v:refname'], {
        cwd: repo,
        timeout: 15_000,
        windowsHide: true,
        encoding: 'utf8',
      });
      return out
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`拉取标签失败：${message}`);
      return [];
    }
  }

  async status(): Promise<UpdaterStatus> {
    const repo = this.repoRoot();
    const current = this.readCurrentVersion();
    const state = this.readState();
    const upgrading = existsSync(this.flagPath());
    const latestRaw = (state.latestVersion as string) || this.cachedLatest;
    const latest = latestRaw.replace(/^v/, '');

    return {
      currentVersion: current,
      latestVersion: latest,
      updateAvailable: Boolean(latest) && compareVersion(latest, current) > 0,
      enabled: Boolean(repo),
      upgrading,
      message: upgrading ? '正在升级，请稍候…' : ((state.message as string) || ''),
      checkedAt: (state.checkedAt as string) || this.checkedAt,
      lastUpgradeAt: (state.lastUpgradeAt as string) || null,
      lastUpgradeResult: (state.lastUpgradeResult as string) || '',
    };
  }

  async check(): Promise<UpdaterStatus> {
    const tags = this.gitFetchTags();
    const latestTag = tags[0] || '';
    const checkedAt = new Date().toISOString();

    this.cachedLatest = latestTag;
    this.checkedAt = checkedAt;
    this.writeState({
      latestVersion: latestTag.replace(/^v/, ''),
      checkedAt,
      message: latestTag ? '' : '未能从 GitHub 获取版本标签',
    });

    return this.status();
  }

  async upgrade(): Promise<UpdaterStatus> {
    // 审计：连点「立即升级」时只允许一个升级流程
    if (this.upgradingLock) {
      return { ...(await this.status()), message: '已经有一个升级在进行中' };
    }
    this.upgradingLock = true;
    try {
      const repo = this.repoRoot();
      if (!repo) {
        return { ...(await this.status()), message: '当前目录不是 git 仓库，无法升级' };
      }
      if (existsSync(this.flagPath())) {
        return { ...(await this.status()), message: '已经有一个升级在进行中' };
      }

      const status = await this.check();
      if (!status.updateAvailable) {
        return { ...status, message: '已是最新版本' };
      }

      mkdirSync(join(this.workbenchRoot(), 'logs'), { recursive: true });
      writeFileSync(this.flagPath(), new Date().toISOString(), 'utf8');
      this.writeState({
        lastUpgradeAt: new Date().toISOString(),
        lastUpgradeResult: '进行中',
        message: `正在升级到 v${status.latestVersion}`,
      });

      const script = join(this.workbenchRoot(), 'scripts', 'updater-run.js');
      const child = spawn(process.execPath, [script, `v${status.latestVersion}`], {
        cwd: this.workbenchRoot(),
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: { ...process.env, LC_REPO_ROOT: repo, LC_WORKBENCH_ROOT: this.workbenchRoot() },
      });
      child.unref();

      return {
        ...status,
        upgrading: true,
        message: `正在升级到 v${status.latestVersion}（服务将在完成后自动重启）`,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`发起升级失败：${message}`);
      return { ...(await this.status()), message: `发起升级失败：${message}` };
    } finally {
      this.upgradingLock = false;
    }
  }
}