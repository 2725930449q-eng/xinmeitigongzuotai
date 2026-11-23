import { Global, Module, OnApplicationShutdown } from '@nestjs/common';
import { DRIZZLE_DATABASE } from '@lark-apaas/fullstack-nestjs-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

/**
 * 本地 PostgreSQL 适配层。
 *
 * 业务服务暂时继续使用原项目的 DRIZZLE_DATABASE 注入令牌，
 * 这样可以先替换运行时而不重写所有业务查询。原始妙搭项目不改，
 * 本模块只存在于 local-workbench 开发副本。
 */
@Global()
@Module({
  providers: [
    {
      provide: DRIZZLE_DATABASE,
      useFactory: async () => {
        const url = process.env.DATABASE_URL;
        if (!url) {
          throw new Error(
            '未配置 DATABASE_URL。请在 local-workbench/.env.local 中填写本地 PostgreSQL 连接串。',
          );
        }

        const client = postgres(url, {
          max: Number(process.env.DATABASE_POOL_MAX || 5),
          idle_timeout: Number(process.env.DATABASE_IDLE_TIMEOUT || 20),
          connect_timeout: Number(process.env.DATABASE_CONNECT_TIMEOUT || 10),
          prepare: false,
        });

        // 妙搭原始 schema 使用两个复合类型；本地模式在首次启动时自动准备它们。
        await client.unsafe(`DO $$
          BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_profile') THEN
              CREATE TYPE user_profile AS (id text);
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'file_attachment') THEN
              CREATE TYPE file_attachment AS (bucket_id text, file_path text);
            END IF;
          END
        $$;`);

        return drizzle(client);
      },
    },
  ],
  exports: [DRIZZLE_DATABASE],
})
export class LocalDatabaseModule implements OnApplicationShutdown {
  async onApplicationShutdown() {
    // postgres-js 客户端由连接池管理；进程退出时由 Node 释放连接。
    // 这里保留生命周期钩子，后续接入正式 provider 后统一收口关闭逻辑。
  }
}
