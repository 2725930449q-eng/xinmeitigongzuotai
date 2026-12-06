import { Module } from '@nestjs/common';
import { ViralController } from './viral.controller';
import { ViralService } from './viral.service';
import { WritingMethodsModule } from '../writing-methods/writing-methods.module';

@Module({
  imports: [WritingMethodsModule],
  controllers: [ViralController],
  providers: [ViralService],
  exports: [ViralService],
})
export class ViralModule {}
