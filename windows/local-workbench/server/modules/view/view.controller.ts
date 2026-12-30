import { All, Controller, Get, NotFoundException, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

@Controller()
export class ViewController {
  /** 前端入口文件是否存在（生产构建后才会有） */
  private indexExists(): boolean {
    return existsSync(join(process.cwd(), 'dist', 'client', 'index.html'));
  }

  /** 未匹配的 /api 请求（任意 HTTP 方法）统一返回 404，避免落入前端页面或 500 */
  @All(['api', 'api/*'])
  apiNotFound(@Req() req: Request, @Res() res: Response): void {
    res.status(404).json({
      statusCode: 404,
      message: `Cannot ${req.method} ${req.path}`,
      error: 'Not Found',
    });
  }

  @Get(['/', '*'])
  async render(@Req() req: Request, @Res() res: Response): Promise<void> {
    // 未匹配到任何 API 控制器的 /api 请求必须返回 404，不能被前端页面兜底成 200 HTML
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      res.status(404).json({
        statusCode: 404,
        message: `Cannot ${req.method} ${req.path}`,
        error: 'Not Found',
      });
      return;
    }

    // 未构建前端时直接 404，不要抛「找不到视图」造成 500
    if (!this.indexExists()) {
      throw new NotFoundException('前端尚未构建，请先执行 npm run build');
    }

    const platformData = req.__platform_data__ ?? {};
    res.render('index', {
      // don't delete this line, it's used by client to get platform info
      __platform__: JSON.stringify(platformData),
    });
  }
}
