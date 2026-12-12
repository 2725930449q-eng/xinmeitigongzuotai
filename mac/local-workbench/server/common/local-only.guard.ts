import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';

/**
 * 全局「仅本机」守卫（审计 A-4）。
 *
 * 工作台监听 127.0.0.1，但为了防将来误配成 0.0.0.0 / 反向代理暴露，
 * 除以下两类请求外，一律只允许回环地址访问：
 *  - /openapi/*：采集机远程推送，由 HotCollectorController 校验 Bearer 令牌
 *  - /api/health：探活接口，无数据、无鉴权必要
 */
@Injectable()
export class LocalOnlyGuard implements CanActivate {
  private readonly loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const remote = request.socket?.remoteAddress || '';
    if (this.loopback.has(remote)) return true;

    const rawPath = request.path || request.url || '/';
    if (rawPath.startsWith('/openapi/')) return true;
    if (rawPath === '/api/health') return true;

    throw new ForbiddenException('工作台接口只允许本机访问');
  }
}
