import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';

/** 单人本地模式：不依赖已移除的云平台网关，不允许外部网页触发发布任务。 */
@Injectable()
export class LocalAgentGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const isLocalHost = (value: string) => {
      try { return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(value).hostname); }
      catch { return false; }
    };
    const origin = req.headers.origin;
    const localOrigin = !origin || isLocalHost(origin);
    // 需要请求体的方法只接受 JSON / multipart；DELETE 没有请求体，不校验类型。
    // 另有一些 POST 本身不需要参数（如重试），此时内容长度为 0，也放行。
    const bodyMethod = ['POST', 'PUT', 'PATCH'].includes(req.method);
    // 分块传输（chunked）时 content-length 为空且可能带请求体，不能按空 body 放行
    const emptyBody =
      (!req.headers['content-length'] || req.headers['content-length'] === '0') &&
      !req.headers['transfer-encoding'];
    const acceptableWriteBody = !bodyMethod
      || emptyBody
      || req.is('application/json')
      || req.is('multipart/form-data');
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '')
      || !isLocalHost(`http://${req.headers.host}`) || !localOrigin
      || !acceptableWriteBody) {
      throw new ForbiddenException('发布队列只允许本机工作台和本地代理访问');
    }
    return true;
  }
}
