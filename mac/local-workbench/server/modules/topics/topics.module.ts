import { PersonasModule } from '../personas/personas.module';
import { ViralModule } from '../viral/viral.module';
import { Module } from '@nestjs/common';
import { TopicsController } from './topics.controller';
import { TopicsService } from './topics.service';
import { WritingMethodsModule } from '../writing-methods/writing-methods.module';
import { AccountMemoryModule } from '../account-memory/account-memory.module';
import { KnowledgeLearningModule } from '../knowledge-learning/knowledge-learning.module';
import { BenchmarksModule } from '../benchmarks/benchmarks.module';

@Module({
  imports: [PersonasModule, ViralModule, WritingMethodsModule, AccountMemoryModule, KnowledgeLearningModule, BenchmarksModule],
  controllers: [TopicsController],
  providers: [TopicsService],
  exports: [TopicsService],
})
export class TopicsModule {}
