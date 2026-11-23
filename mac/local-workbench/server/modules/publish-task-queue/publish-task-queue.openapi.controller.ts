import {
  Body,
  Controller,
  Param,
  Patch,
  Post,
  UseGuards, UsePipes, ValidationPipe,
} from '@nestjs/common';
import { PublishTaskQueueService } from './publish-task-queue.service';
import {
  ClaimPublishTaskDto,
  ReportLoginStatusDto,
  UpdatePublishTaskResultDto,
} from './publish-task-queue.dto';

import { LocalAgentGuard } from './local-agent.guard';

/** 单人本机代理接口：由本地访问防护控制，不再依赖云平台网关。 */
@UseGuards(LocalAgentGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidUnknownValues: true }))
@Controller('openapi/publish-task-queue')
export class PublishTaskQueueOpenApiController {
  constructor(
    private readonly publishTaskQueueService: PublishTaskQueueService,
  ) {}

  /**
   * 拉取待执行任务（领取并标记为 running，并发安全）
   */
  @Post('claim')
  async claimTasks(@Body() dto: ClaimPublishTaskDto) {
    return this.publishTaskQueueService.claimTasks(dto);
  }

  /**
   * 崩溃自愈：代理启动时把长时间停在 running 的任务放回队列。
   * 只应由本机代理在启动阶段调用。
   */
  @Post('recover')
  async recover(@Body() body: { staleMinutes?: number }) {
    return this.publishTaskQueueService.recoverStale(body?.staleMinutes ?? 3);
  }

  /**
   * 回写任务执行结果
   */
  @Patch(':id/result')
  async updateResult(
    @Param('id') id: string,
    @Body() dto: UpdatePublishTaskResultDto,
  ) {
    return this.publishTaskQueueService.updateResult(id, dto);
  }

  /**
   * 上报执行日志（代理逐行推送，网页端实时查看）
   */
  @Post(':id/log')
  async appendLog(
    @Param('id') id: string,
    @Body() body: { level?: string; message?: string },
  ) {
    if (!body?.message) return { ok: false };
    await this.publishTaskQueueService.appendLog(id, body.level ?? 'info', body.message);
    return { ok: true };
  }

  /**
   * 上报账号登录态
   */
  @Post('login-status/report')
  async reportLoginStatus(@Body() dto: ReportLoginStatusDto) {
    return this.publishTaskQueueService.reportLoginStatus(dto);
  }
}
