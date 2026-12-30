import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { AccountFileParserService } from './file-parser.service';

@Module({
  imports: [
    MulterModule.register({
      dest: '/tmp/account-docs',
      limits: { fileSize: 20 * 1024 * 1024 },
    }),
  ],
  controllers: [AccountsController],
  providers: [AccountsService, AccountFileParserService],
  exports: [AccountsService],
})
export class AccountsModule {}
