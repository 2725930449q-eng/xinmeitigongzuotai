import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { LocalAgentGuard } from '../publish-task-queue/local-agent.guard';
import { UpdaterService } from './updater.service';

@Controller('api/updater')
@UseGuards(LocalAgentGuard)
export class UpdaterController {
  constructor(private readonly updater: UpdaterService) {}

  /** 当前版本与是否有更新（页面轮询用） */
  @Get('status')
  async status() {
    return this.updater.status();
  }

  /** 主动检查 GitHub 最新版本 */
  @Post('check')
  async check() {
    return this.updater.check();
  }

  /** 开始升级（后台执行，前端轮询 status） */
  @Post('upgrade')
  async upgrade() {
    return this.updater.upgrade();
  }
}
