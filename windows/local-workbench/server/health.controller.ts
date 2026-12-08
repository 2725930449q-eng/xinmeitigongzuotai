import { Controller, Get } from '@nestjs/common';

/**
 * 部署验收用的健康检查。
 * 只读，不碰数据库，任何情况下都应返回 200，避免把"数据库没起来"误报成"服务没起来"。
 */
@Controller('api')
export class HealthController {
  @Get('health')
  health() {
    return {
      ok: true,
      service: 'liangce-workbench',
      version: process.env.LIANGCE_VERSION || 'local',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
