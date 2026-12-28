import { Module } from '@nestjs/common';
import { KnowledgeLearningController } from './knowledge-learning.controller';
import { KnowledgeLearningService } from './knowledge-learning.service';
import { AccountFileParserService } from '../accounts/file-parser.service';

@Module({
  controllers: [KnowledgeLearningController],
  providers: [KnowledgeLearningService, AccountFileParserService],
  exports: [KnowledgeLearningService],
})
export class KnowledgeLearningModule {}
