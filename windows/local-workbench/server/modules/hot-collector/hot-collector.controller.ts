import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
} from '@nestjs/common';

import { HotCollectorService } from './hot-collector.service';
import { HotTokenService } from './hot-token.service';

/** 采集端推送接口：必须带 Bearer 令牌 */
@Controller('openapi')
export class HotCollectorController {
  constructor(
    private readonly service: HotCollectorService,
    private readonly token: HotTokenService,
  ) {}

  @Post('hot-items')
  ingestItems(@Headers('authorization') auth: string | undefined, @Body() body: unknown) {
    this.token.verify(auth);
    return this.service.ingestItems(body as Parameters<HotCollectorService['ingestItems']>[0]);
  }

  @Post('hot-metrics')
  ingestMetrics(@Headers('authorization') auth: string | undefined, @Body() body: unknown) {
    this.token.verify(auth);
    return this.service.ingestMetrics(body as Parameters<HotCollectorService['ingestMetrics']>[0]);
  }

  @Post('hot-details')
  ingestDetail(@Headers('authorization') auth: string | undefined, @Body() body: unknown) {
    this.token.verify(auth);
    return this.service.ingestDetail(body as Parameters<HotCollectorService['ingestDetail']>[0]);
  }

  @Post('hot-archive-batch')
  ingestArchiveBatch(
    @Headers('authorization') auth: string | undefined,
    @Body() body: unknown,
  ) {
    this.token.verify(auth);
    return this.service.ingestArchiveBatch(
      body as Parameters<HotCollectorService['ingestArchiveBatch']>[0],
    );
  }

  @Post('collector/heartbeat')
  heartbeat(@Headers('authorization') auth: string | undefined, @Body() body: unknown) {
    this.token.verify(auth);
    return this.service.heartbeat(body as Parameters<HotCollectorService['heartbeat']>[0]);
  }
}

/** 工作台查询接口 */
@Controller('api/radar')
export class HotQueryController {
  constructor(private readonly service: HotCollectorService) {}

  @Get('hot')
  listHot(
    @Query('platform') platform?: string,
    @Query('date') date?: string,
    @Query('days') days?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.listHot({
      platform,
      date,
      days: days ? Number(days) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('hot/:platform/:externalId')
  getItem(@Param('platform') platform: string, @Param('externalId') externalId: string) {
    return this.service.getItem(platform, externalId);
  }

  @Get('stats')
  stats(@Query('date') date?: string) {
    return this.service.stats(date);
  }
}
