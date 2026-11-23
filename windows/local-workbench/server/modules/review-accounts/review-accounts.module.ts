import { Module } from '@nestjs/common';
import { LocalDatabaseModule } from '@server/database/local-database.module';
import { ReviewAccountsController, ReviewApiConfigController } from './review-accounts.controller';
import { ReviewAccountsService } from './review-accounts.service';
import { ReviewApiConfigService } from './review-api-config.service';
import { ReviewCollectorService } from './review-collector.service';
import { ReviewCollectQueueService } from './review-collect-queue.service';
import { ReviewOpenApiController } from './review-openapi.controller';

@Module({
  imports: [LocalDatabaseModule],
  controllers: [ReviewAccountsController, ReviewApiConfigController, ReviewOpenApiController],
  providers: [ReviewAccountsService, ReviewApiConfigService, ReviewCollectorService, ReviewCollectQueueService],
})
export class ReviewAccountsModule {}
