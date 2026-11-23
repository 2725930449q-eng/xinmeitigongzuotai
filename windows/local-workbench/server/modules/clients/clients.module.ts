import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { ClientsController } from './clients.controller';
import { ClientsService } from './clients.service';
import { FileParserService } from './file-parser.service';
import { FeishuConfigModule } from '../feishu-config/feishu-config.module';

@Module({
  imports: [
    MulterModule.register({
      dest: '/tmp/client-docs',
      limits: { fileSize: 20 * 1024 * 1024 },
    }),
    FeishuConfigModule,
  ],
  controllers: [ClientsController],
  providers: [ClientsService, FileParserService],
})
export class ClientsModule {}
