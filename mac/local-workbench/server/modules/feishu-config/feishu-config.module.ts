import { Module } from '@nestjs/common';
import { FeishuConfigController } from './feishu-config.controller';
import { FeishuConfigService } from './feishu-config.service';
import { FeishuApiService } from './feishu-api.service';

@Module({
  controllers: [FeishuConfigController],
  providers: [FeishuConfigService, FeishuApiService],
  exports: [FeishuApiService],
})
export class FeishuConfigModule {}
