import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Controller, Get } from '@nestjs/common';

/**
 * 版本号优先取环境变量（便携版由启动器注入），
 * 否则读工作台目录下的 VERSION 文件，方便采集端/AI 直接判断工作台版本。
 */
function resolveVersion(): string {
  const fromEnv = process.env.LIANGCE_VERSION?.trim();
  if (fromEnv) return fromEnv;
  try {
    const fromFile = readFileSync(join(process.cwd(), 'VERSION'), 'utf8').trim();
    return fromFile || 'unknown';
  } catch {
    return 'unknown';
  }
}

const SERVICE_VERSION = resolveVersion();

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
      version: SERVICE_VERSION,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
