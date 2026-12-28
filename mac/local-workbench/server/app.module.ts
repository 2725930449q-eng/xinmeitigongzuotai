import { APP_FILTER } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LocalDatabaseModule } from './database/local-database.module';
import { LocalCapabilityModule } from './ai/local-capability.module';
import { LocalFileModule } from './files/local-file.module';

import { GlobalExceptionFilter } from './common/filters/exception.filter';
import { HealthController } from './health.controller';
import { ViewModule } from './modules/view/view.module';
import { AccountsModule } from './modules/accounts/accounts.module';
import { AccountMemoryModule } from './modules/account-memory/account-memory.module';
import { ClientsModule } from './modules/clients/clients.module';
import { ProfileModule } from './modules/profile/profile.module';
import { TopicsModule } from './modules/topics/topics.module';
import { PersonasModule } from './modules/personas/personas.module';
import { RadarModule } from './modules/radar/radar.module';
import { HotCollectorModule } from './modules/hot-collector/hot-collector.module';
import { WritingMethodsModule } from './modules/writing-methods/writing-methods.module';
import { ViralModule } from './modules/viral/viral.module';
import { ScriptsModule } from './modules/scripts/scripts.module';
import { MaterialsModule } from './modules/materials/materials.module';
import { EditingTasksModule } from './modules/editing-tasks/editing-tasks.module';
import { PublishModule } from './modules/publish/publish.module';
import { PublishTaskQueueModule } from './modules/publish-task-queue/publish-task-queue.module';
import { PublishScheduleModule } from './modules/publish-schedule/publish-schedule.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { ReviewAccountsModule } from './modules/review-accounts/review-accounts.module';
import { UpdaterModule } from './modules/updater/updater.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { AiAssistantModule } from './modules/ai-assistant/ai-assistant.module';
import { KnowledgeLearningModule } from './modules/knowledge-learning/knowledge-learning.module';
import { BenchmarksModule } from './modules/benchmarks/benchmarks.module';

import { LocalOnlyGuard } from './common/local-only.guard';

@Module({
  controllers: [HealthController],
  imports: [
    LocalDatabaseModule,
    LocalCapabilityModule,
    LocalFileModule,
    // ====== @route-section: business-modules START ======
    DashboardModule,
    AiAssistantModule,
    KnowledgeLearningModule,
    BenchmarksModule,
    AccountsModule,
    AccountMemoryModule,
    ClientsModule,
    ProfileModule,
    TopicsModule,
    PersonasModule,
    RadarModule,
    HotCollectorModule,
    WritingMethodsModule,
    ViralModule,
    ScriptsModule,
    MaterialsModule,
    EditingTasksModule,
    PublishModule,
    PublishTaskQueueModule,
    PublishScheduleModule,
    ReviewsModule,
    ReviewAccountsModule,
    UpdaterModule,
    // ====== @route-section: business-modules END ======

    // ⚠️ @route-order: last
    // ViewModule is the fallback route module, must be registered last.
    ViewModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: LocalOnlyGuard },
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppModule {}
