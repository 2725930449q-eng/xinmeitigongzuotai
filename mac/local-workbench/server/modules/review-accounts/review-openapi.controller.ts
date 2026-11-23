import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ReviewCollectQueueService, type LocalCollectPost } from './review-collect-queue.service';

/** 供本地代理调用：领取采集任务、回写结果。 */
@Controller('openapi/review-collect')
export class ReviewOpenApiController {
  constructor(private readonly queue: ReviewCollectQueueService) {}

  @Post('claim')
  async claim(@Body() body?: { platform?: string }) {
    return this.queue.claim(body?.platform ?? 'douyin');
  }

  @Post(':id/progress')
  async progress(@Param('id') id: string, @Body() body: { phase?: string; message?: string }) {
    return this.queue.progress(id, body?.phase ?? 'info', body?.message ?? '');
  }

  @Post(':id/result')
  async report(
    @Param('id') id: string,
    @Body() body: { ok: boolean; message?: string; posts?: LocalCollectPost[] },
  ) {
    return this.queue.report(id, body);
  }
}
