import { Body, Controller, ForbiddenException, Get, Post, Put, Req, Res, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AiSettingsService } from './ai-settings.service';

@Controller('api/settings/ai')
export class AiSettingsController {
  private testing = false;
  constructor(private readonly settings: AiSettingsService) {}
  private protect(req: Request, res: Response, write = false) {
    res.setHeader('Cache-Control', 'no-store');
    const allowed = (value: string) => {
      try {
        const u = new URL(value);
        return ['http:', 'https:'].includes(u.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
          && ['3000', '8080'].includes(u.port);
      } catch { return false; }
    };
    const remote = req.socket.remoteAddress || '';
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)
      || !allowed(`http://${req.headers.host}`)
      || (req.headers.origin !== undefined && !allowed(req.headers.origin))
      || (write && (!req.is('application/json') || req.headers['x-local-workbench'] !== '1'))) {
      throw new ForbiddenException('AI 配置仅允许从本机工作台访问');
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
  @Post('test')
  async test(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown) {
    this.protect(req, res, true);
    if (this.testing) throw new HttpException('连接测试进行中，请稍候', 429);
    this.testing = true;
    try { return await this.settings.test(body); }
    finally { this.testing = false; }
  }
}
