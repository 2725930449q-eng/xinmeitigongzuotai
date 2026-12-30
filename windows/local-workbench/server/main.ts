import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { join, extname, basename } from 'path';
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
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    // 每次构建都会生成带哈希的新资源名；入口页面必须实时获取，避免白屏时继续引用旧资源。
    if (req.method === 'GET' && !req.path.startsWith('/api/') && !req.path.startsWith('/assets/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
    }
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
  // /local-files 放的是上传的视频/图片，只允许安全媒体直接内联；
  // .html / .svg 等同源渲染会执行脚本，统一改成下载，避免预览变成 XSS 入口。
  const INLINE_MEDIA_EXTENSIONS = new Set([
    '.jpg',
    '.jpeg',
    '.png',
    '.gif',
    '.webp',
    '.mp4',
    '.mov',
    '.m4v',
    '.avi',
    '.mkv',
    '.webm',
    '.mp3',
    '.wav',
    '.bmp',
    '.avif',
    '.m4a',
    '.ogg',
    '.aac',
  ]);
  app.useStaticAssets(join(process.cwd(), 'data', 'uploads'), {
    prefix: '/local-files',
    setHeaders: (res, filePath) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const ext = extname(filePath).toLowerCase();
      if (!INLINE_MEDIA_EXTENSIONS.has(ext)) {
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(basename(filePath))}`);
      }
    },
  });
  // 前端构建产物：/assets、/favicon 等静态文件直接返回，index:false 保证 / 仍走模板渲染
  app.useStaticAssets(join(process.cwd(), 'dist', 'client'), {
    prefix: '/',
    index: false,
    setHeaders: (res, filePath) => {
      // 入口 HTML 由模板动态渲染，禁止浏览器/代理缓存旧版资源引用；
      // 带哈希的静态资源可长期缓存，但本地客户端更新后必须先拿到新入口。
      if (extname(filePath).toLowerCase() === '.html') {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
      }
    },
  });

  await app.listen(port, host);
  logger.log(`Server running on ${host}:${port}`);
  logger.log(`API endpoints ready at http://${host}:${port}/api`);
}

bootstrap();
