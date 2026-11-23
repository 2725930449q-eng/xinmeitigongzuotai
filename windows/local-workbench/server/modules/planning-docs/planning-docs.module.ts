import { Module } from '@nestjs/common';
import { PlanningDocsController } from './planning-docs.controller';
import { PlanningDocsService } from './planning-docs.service';

@Module({
  controllers: [PlanningDocsController],
  providers: [PlanningDocsService],
})
export class PlanningDocsModule {}
