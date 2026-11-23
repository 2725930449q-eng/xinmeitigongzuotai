import { Module } from '@nestjs/common';
import { EditingTasksController } from './editing-tasks.controller';
import { EditingTasksService } from './editing-tasks.service';

@Module({
  controllers: [EditingTasksController],
  providers: [EditingTasksService],
})
export class EditingTasksModule {}
