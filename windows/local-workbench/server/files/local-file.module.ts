import { Global, Module } from '@nestjs/common';
import { FileService } from '@lark-apaas/fullstack-nestjs-core';
import { LocalFileService } from './local-file.service';
import { LocalFileController } from './local-file.controller';

@Global()
@Module({
  controllers: [LocalFileController],
  providers: [
    LocalFileService,
    {
      provide: FileService,
      useExisting: LocalFileService,
    },
  ],
  exports: [FileService, LocalFileService],
})
export class LocalFileModule {}
