import { Body, Controller, ForbiddenException, Get, Post, Put, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';

import { AsrSettingsService } from './asr-settings.service';

@Controller('api/settings/asr')
export class AsrSettingsController {
  constructor(private readonly settings: AsrSettingsService) {}

  private protect(req: Request, res: Response, write = false) {
    res.setHeader('Cache-Control', 'no-store');
    const allowed = (value: string) => {
      try {
        const url = new URL(value);
        return (
          ['http:', 'https:'].includes(url.protocol) &&
          ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
          ['3000', '8080'].includes(url.port)
        );
      } catch {
        return false;
      }
    };
    const remote = req.socket.remoteAddress || '';
    if (
      !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote) ||
      !allowed(`http://${req.headers.host}`) ||
      (req.headers.origin !== undefined && !allowed(req.headers.origin)) ||
      (write && (!req.is('application/json') || req.headers['x-local-workbench'] !== '1'))
    ) {
      throw new ForbiddenException('转写配置仅允许从本机工作台访问');
    }
  }

  @Get()
  get(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.protect(req, res);
    return this.settings.status();
  }

  @Put()
  save(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    this.protect(req, res, true);
    return this.settings.save(body);
  }

  /** 简单连通性检查：只验证配置是否齐全，不做真实转写（避免每次测试都花钱）。 */
  @Post('check')
  check(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.protect(req, res, true);
    const status = this.settings.status();
    return {
      ok: status.provider === 'deepseek' || status.ready,
      provider: status.provider,
      message:
        status.provider === 'deepseek'
          ? '当前使用 DeepSeek 转写（按 110 秒切片）'
          : status.ready
            ? '豆包转写配置齐全'
            : '豆包配置不完整，请补全 API Key 与 TOS',
    };
  }
}
