import { Module } from '@nestjs/common';
import { TopicsController } from './topics.controller';
import { TopicsService } from './topics.service';
import { WritingMethodsModule } from '../writing-methods/writing-methods.module';

@Module({
  imports: [WritingMethodsModule],
  controllers: [TopicsController],
  providers: [TopicsService],
})
export class TopicsModule {}
