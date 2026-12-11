import { Module } from '@nestjs/common';
import { HotCollectorService } from './hot-collector.service';
import { HotCollectorController, HotQueryController } from './hot-collector.controller';
import { HotTokenService } from './hot-token.service';

@Module({
  controllers: [HotCollectorController, HotQueryController],
  providers: [HotCollectorService, HotTokenService],
  exports: [HotCollectorService, HotTokenService],
})
export class HotCollectorModule {}
