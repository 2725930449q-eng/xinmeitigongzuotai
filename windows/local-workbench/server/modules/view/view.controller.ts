import { Controller, Get, NotFoundException, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

@Controller()
export class ViewController {
  /** 前端入口文件是否存在（生产构建后才会有） */
  private indexExists(): boolean {
    return existsSync(join(process.cwd(), 'dist', 'client', 'index.html'));
  }

  @Get(['/', '*'])
  async render(@Req() req: Request, @Res() res: Response): Promise<void> {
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
