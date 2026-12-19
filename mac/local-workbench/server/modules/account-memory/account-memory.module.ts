import { Module } from '@nestjs/common';
import { AccountMemoryController } from './account-memory.controller';
import { AccountMemoryService } from './account-memory.service';

@Module({
  controllers: [AccountMemoryController],
  providers: [AccountMemoryService],
  exports: [AccountMemoryService],
})
export class AccountMemoryModule {}
