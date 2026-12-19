import { Module } from '@nestjs/common';
import { TopicsController } from './topics.controller';
import { TopicsService } from './topics.service';
import { WritingMethodsModule } from '../writing-methods/writing-methods.module';
import { AccountMemoryModule } from '../account-memory/account-memory.module';

@Module({
  imports: [WritingMethodsModule, AccountMemoryModule],
  controllers: [TopicsController],
  providers: [TopicsService],
})
export class TopicsModule {}
