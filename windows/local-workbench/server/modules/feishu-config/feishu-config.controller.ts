import { Controller, Get, Post, Body } from '@nestjs/common';
import { FeishuConfigService } from './feishu-config.service';
import { FeishuConfigUpdateDto } from './feishu-config.dto';
import type {
  FeishuConfigResponse,
  FeishuConnectionTestResponse,
} from '@shared/api.interface';

@Controller('api/feishu-config')
export class FeishuConfigController {
  constructor(private readonly feishuConfigService: FeishuConfigService) {}

  @Get()
  async getConfig(): Promise<FeishuConfigResponse> {
    return this.feishuConfigService.getConfig();
  }

  @Post()
  async saveConfig(
    @Body() dto: FeishuConfigUpdateDto,
  ): Promise<FeishuConfigResponse> {
    return this.feishuConfigService.saveConfig(dto);
  }

  @Post('test')
  async testConnection(): Promise<FeishuConnectionTestResponse> {
    return this.feishuConfigService.testConnection();
  }
}
