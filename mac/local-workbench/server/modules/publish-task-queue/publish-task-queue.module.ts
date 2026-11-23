import { Module } from '@nestjs/common';
import { PublishTaskQueueController } from './publish-task-queue.controller';
import { PublishTaskQueueOpenApiController } from './publish-task-queue.openapi.controller';
import { PublishTaskQueueService } from './publish-task-queue.service';

@Module({
  controllers: [
    PublishTaskQueueController,
    PublishTaskQueueOpenApiController,
  ],
  providers: [PublishTaskQueueService],
})
export class PublishTaskQueueModule {}
