import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { AiAssistantController } from './ai-assistant.controller';
import { AiAssistantService } from './ai-assistant.service';
import { AiBusinessQueryService } from './ai-business-query.service';
import { AccountFileParserService } from '../accounts/file-parser.service';
import { ClientsModule } from '../clients/clients.module';
import { AccountsModule } from '../accounts/accounts.module';
import { TopicsModule } from '../topics/topics.module';
import { ScriptsModule } from '../scripts/scripts.module';

@Module({
  imports: [
    ClientsModule,
    AccountsModule,
    TopicsModule,
    ScriptsModule,
    MulterModule.register({
      limits: { fileSize: 500 * 1024 * 1024, files: 1 },
    }),
  ],
  controllers: [AiAssistantController],
  providers: [AiAssistantService, AiBusinessQueryService, AccountFileParserService],
})
export class AiAssistantModule {}
