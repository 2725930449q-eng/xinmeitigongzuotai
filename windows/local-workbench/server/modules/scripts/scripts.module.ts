import { Module } from '@nestjs/common';
import { ScriptsController } from './scripts.controller';
import { ScriptsService } from './scripts.service';
import { PersonasModule } from '../personas/personas.module';
import { WritingMethodsModule } from '../writing-methods/writing-methods.module';
import { ViralModule } from '../viral/viral.module';
import { AccountMemoryModule } from '../account-memory/account-memory.module';
import { KnowledgeLearningModule } from '../knowledge-learning/knowledge-learning.module';
import { BenchmarksModule } from '../benchmarks/benchmarks.module';

@Module({
  imports: [PersonasModule, WritingMethodsModule, ViralModule, AccountMemoryModule, KnowledgeLearningModule, BenchmarksModule],
  controllers: [ScriptsController],
  providers: [ScriptsService],
  exports: [ScriptsService],
})
export class ScriptsModule {}
