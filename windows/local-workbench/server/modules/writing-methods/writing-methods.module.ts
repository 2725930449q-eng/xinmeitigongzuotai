import { Module } from '@nestjs/common';
import { WritingMethodsController } from './writing-methods.controller';
import { WritingMethodsService } from './writing-methods.service';

@Module({
  controllers: [WritingMethodsController],
  providers: [WritingMethodsService],
  exports: [WritingMethodsService],
})
export class WritingMethodsModule {}
