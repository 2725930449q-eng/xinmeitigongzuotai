import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { ReviewAccountsService, type UpsertBindingDto } from './review-accounts.service';
import { ReviewApiConfigService } from './review-api-config.service';
import { ReviewCollectorService } from './review-collector.service';
import { ReviewCollectQueueService } from './review-collect-queue.service';

@Controller('api/review-accounts')

export class ReviewAccountsController {
  constructor(
    private readonly service: ReviewAccountsService,
    private readonly configService: ReviewApiConfigService,
    private readonly collector: ReviewCollectorService,
    private readonly localQueue: ReviewCollectQueueService,
  ) {}

  @Get()
  async list() {
    return this.service.list();
  }

  @Get(':accountId/collect-local/jobs')
  async localJobs(@Param('accountId') accountId: string) {
    return this.localQueue.listJobs(accountId);
  }

  @Get(':accountId/jobs')
  async jobs(@Param('accountId') accountId: string) {
    return this.service.listJobs(accountId);
  }

  @Get(':accountId/topic-options')
  async topicOptions(@Param('accountId') accountId: string) {
    return this.service.topicOptions(accountId);
  }

  @Post(':accountId/posts/:postId/link')
  async linkTopic(
    @Param('accountId') accountId: string,
    @Param('postId') postId: string,
    @Body() body: { topicId?: string | null },
  ) {
    return this.service.linkTopic(accountId, postId, body?.topicId ?? null);
  }

  @Get(':accountId/posts')
  async postsPage(@Param('accountId') accountId: string, @Query('platform') platform?: string) {
    return this.service.listPosts(accountId, platform);
  }

  @Get(':accountId')
  async detail(@Param('accountId') accountId: string) {
    return this.service.detailByAccount(accountId);
  }

  @Post(':accountId/collect-local')
  async collectLocal(
    @Param('accountId') accountId: string,
    @Body() body?: { platform?: string; mode?: 'full' | 'refresh'; startDate?: string; endDate?: string },
  ) {
    return this.localQueue.enqueue(
      accountId,
      body?.platform ?? 'douyin',
      body?.mode ?? 'full',
      body?.startDate,
      body?.endDate,
    );
  }

  @Get(':accountId/collect-local/:jobId')
  async collectLocalStatus(
    @Param('accountId') accountId: string,
    @Param('jobId') jobId: string,
  ) {
    return this.localQueue.status(accountId, jobId);
  }

  @Post(':accountId/collect')
  async collect(
    @Param('accountId') accountId: string,
    @Body() body?: { limit?: number; startDate?: string; endDate?: string },
  ) {
    try {
      return await this.collector.collectDouyin(accountId, body ?? {});
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await this.service.markLatestJobFailed(accountId, reason);
      throw error;
    }
  }

  @Post()
  async upsert(@Body() dto: UpsertBindingDto) {
    return this.service.upsert(dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}

@Controller('api/review-api-config')
export class ReviewApiConfigController {
  constructor(private readonly configService: ReviewApiConfigService) {}

  @Get()
  async get() {
    return this.configService.get();
  }

  @Post()
  async save(@Body() body: { baseUrl?: string; token?: string }) {
    return this.configService.save(body ?? {});
  }

  @Post('ping')
  async ping() {
    return this.configService.ping();
  }
}
