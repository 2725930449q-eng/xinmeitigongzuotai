import { Module } from '@nestjs/common';
import { BenchmarksController, BenchmarkWorksController } from './benchmarks.controller';
import { BenchmarksService } from './benchmarks.service';

@Module({
  controllers: [BenchmarksController, BenchmarkWorksController],
  providers: [BenchmarksService],
  exports: [BenchmarksService],
})
export class BenchmarksModule {}
