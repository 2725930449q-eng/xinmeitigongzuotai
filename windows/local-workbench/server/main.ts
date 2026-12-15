import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { basename, extname, join } from 'path';
import { __express as hbsExpressEngine } from 'hbs';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

/** 允许访问本机 API 的来源：只有工作台自己 */
const ALLOWED_ORIGINS = [
  'http://127.0.0.1:8080',
  'http://localhost:8080',
  'http://127.0.0.1:3000',
  'http://localhost:3000',
];

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: process.env.NODE_ENV !== 'development',
  });
  // 只允许本机回环来源（端口可能被自动避让，按 hostname 判断，不写死端口）
  const isLoopbackOrigin = (origin: string): boolean => {
    try {
      const url = new URL(origin);
      return (
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      );
    } catch {
      return false;
    }
  };
  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || ALLOWED_ORIGINS.includes(origin) || isLoopbackOrigin(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  // 审计 A-15：基础安全响应头（本地应用也防止被其他网页嵌入/嗅探）
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // 全局参数校验：让各 DTO 上的 class-validator 规则真正生效
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      forbidUnknownValues: true,
      transformOptions: { enableImplicitConversion: false },
      whitelist: false,
      forbidNonWhitelisted: false,
    }),
  );



  // 采集结果动辄几百 KB（一次几十上百条作品），默认 100KB 会报 PayloadTooLarge
  app.useBodyParser('json', { limit: '20mb' });
  app.useBodyParser('urlencoded', { limit: '20mb', extended: true });


  const logger = new Logger('Bootstrap');
  const host = process.env.SERVER_HOST || 'localhost';
  const port = Number(process.env.SERVER_PORT || '3000');

  // 注册视图引擎, 渲染 client 目录下的 html 文件
  app.setBaseViewsDir(join(process.cwd(), 'dist/client'));
  app.setViewEngine('html');
  app.engine('html', hbsExpressEngine);
  // 审计：上传目录只允许内联展示白名单内的图片/音视频；
  // 其他扩展名（如 .html/.svg）强制下载，避免同源脚本执行
  const INLINE_SAFE_EXTS = new Set([
    '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif',
    '.mp4', '.mov', '.webm', '.m4v',
    '.mp3', '.m4a', '.wav', '.ogg', '.aac',
  ]);
  app.useStaticAssets(join(process.cwd(), 'data', 'uploads'), {
    prefix: '/local-files',
    setHeaders: (res, filePath) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const ext = extname(filePath).toLowerCase();
      if (!INLINE_SAFE_EXTS.has(ext)) {
        res.setHeader(
          'Content-Disposition',
          `attachment; filename*=UTF-8''${encodeURIComponent(basename(filePath))}`,
        );
      }
    },
  });
  // 前端构建产物：/assets、/favicon 等静态文件直接返回，index:false 保证 / 仍走模板渲染
  app.useStaticAssets(join(process.cwd(), 'dist', 'client'), {
    prefix: '/',
    index: false,
  });

  await app.listen(port, host);
  logger.log(`Server running on ${host}:${port}`);
  logger.log(`API endpoints ready at http://${host}:${port}/api`);
}

bootstrap();
