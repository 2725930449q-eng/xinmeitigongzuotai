import { Module } from '@nestjs/common';
import { PublishScheduleController } from './publish-schedule.controller';
import { PublishScheduleService } from './publish-schedule.service';

@Module({
  controllers: [PublishScheduleController],
  providers: [PublishScheduleService],
})
export class PublishScheduleModule {}
