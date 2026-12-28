import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { BusinessException } from '../interfaces/exception.interface';
import { HTTP_STATUS_TO_RESPONSE_CODE_MAP, ResponseCode } from '../constants/api_response_code';
import { ApiErrorResponse } from '../interfaces/api_response.interface';

// 全局异常过滤器，用于捕获所有未处理的异常
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
     
    // 如果响应头已发送，则不处理
    if (response.headersSent) {
      return;
    }

    let errorResponse: Omit<ApiErrorResponse, 'httpStatus'>;
    let httpStatus: HttpStatus;

    if (exception instanceof BusinessException) {
      // 业务异常
      httpStatus = exception.httpStatus;
      errorResponse = {
        error: {
          code: exception.code,
          message: exception.message,
          details: exception.details,
          fieldErrors: exception.fieldErrors,
          timestamp: Date.now(),
        },
      };
    } else if (exception instanceof HttpException) {
      // HTTP异常
      httpStatus = exception.getStatus() as HttpStatus;
      const exceptionResponse = exception.getResponse();

      errorResponse = {
        error: {
          code: HTTP_STATUS_TO_RESPONSE_CODE_MAP[httpStatus],
          message: typeof exceptionResponse === 'string' ? exceptionResponse : exception.message,
          details: typeof exceptionResponse === 'object' ? JSON.stringify(exceptionResponse) : undefined,
          timestamp: Date.now(),
        },
      };
    } else if (
      typeof exception === 'object' &&
      exception !== null &&
      ((exception as { code?: unknown }).code === '22P02' ||
        // 审计补充：drizzle 会把 Postgres 错误包一层，code 在 cause 里
        (exception as { cause?: { code?: unknown } }).cause?.code === '22P02')
    ) {
      // Postgres invalid_text_representation：路径/查询参数与列类型不匹配（最常见是非法 UUID）
      // 与「合法 UUID 但记录不存在」走同一条 not-found 语义，避免 500 噪声
      httpStatus = HttpStatus.NOT_FOUND;
      errorResponse = {
        error: {
          code: ResponseCode.NOT_FOUND,
          message: '资源不存在',
          timestamp: Date.now(),
        },
      };
    } else {
      // 未知异常
      httpStatus = HttpStatus.INTERNAL_SERVER_ERROR;
      // 记录未处理异常，便于排查（只写日志，不改响应）
      try {
        const err = exception as Error;
        Logger.error(
          `[UNHANDLED] ${err?.name || 'Error'}: ${err?.message || String(exception)}`,
          err?.stack,
          'GlobalExceptionFilter',
        );
        try {
          appendFileSync(
            join(process.cwd(), 'logs', 'unhandled.log'),
            `[${new Date().toISOString()}] ${err?.name || 'Error'}: ${err?.message || String(exception)}\n${err?.stack || ''}\n\n`,
          );
        } catch {
          /* 日志文件不可写时忽略 */
        }
      } catch {
        /* 日志失败不影响响应 */
      }
      errorResponse = {
        error: {
          code: ResponseCode.INTERNAL_ERROR,
          message: '服务器内部错误',
          // 只有开发模式才把堆栈返回给前端；生产/日常使用只写日志
          ...(process.env.NODE_ENV === 'development'
            ? {
                stack: (exception as Error).stack,
                cause: (exception as Error).cause as string,
              }
            : {}),
          timestamp: Date.now(),
        },
      };
    }

    response.status(httpStatus).json(errorResponse);
  }
}
