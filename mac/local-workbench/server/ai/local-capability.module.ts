import { Global, Module } from '@nestjs/common';
import { CapabilityService } from '@lark-apaas/fullstack-nestjs-core';
import { LocalCapabilityService } from './local-capability.service';
import { AiSettingsService } from './ai-settings.service';
import { AiSettingsController } from './ai-settings.controller';

/** 本地模式下以 DeepSeek 兼容调用替代妙搭 CapabilityService。 */
@Global()
@Module({
  controllers: [AiSettingsController],
  providers: [
    AiSettingsService,
    LocalCapabilityService,
    {
      provide: CapabilityService,
      useExisting: LocalCapabilityService,
    },
  ],
  exports: [CapabilityService, LocalCapabilityService],
})
export class LocalCapabilityModule {}
