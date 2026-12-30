import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { PublishScheduleService } from './publish-schedule.service';

@Controller('api/publish-schedule')
export class PublishScheduleController {
  constructor(private readonly scheduleService: PublishScheduleService) {}

  @Get('slots')
  async slots(
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('accountId') accountId?: string,
    @Query('clientId') clientId?: string,
  ) {
    return this.scheduleService.listSlots({ from, to, accountId, clientId });
  }

  @Post('skip')
  async skip(@Body() body: { accountId: string; date: string; slotIndex?: number }) {
    return this.scheduleService.skip(body);
  }

  @Post('unskip')
  async unskip(@Body() body: { accountId: string; date: string; slotIndex?: number }) {
    return this.scheduleService.unskip(body);
  }
}
