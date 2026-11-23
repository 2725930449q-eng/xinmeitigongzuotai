import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { EditingTasksService } from './editing-tasks.service';
import {
  CreateEditingTaskDto,
  EditingTaskQueryDto,
  UpdateEditingTaskDto,
} from './editing-tasks.dto';

@Controller('api/editing-tasks')
export class EditingTasksController {
  constructor(private readonly editingTasksService: EditingTasksService) {}

  @Get()
  async findAll(@Query() query: EditingTaskQueryDto) {
    return this.editingTasksService.findAll(query);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.editingTasksService.findOne(id);
  }

  @Post()
  async create(@Body() dto: CreateEditingTaskDto) {
    return this.editingTasksService.create(dto);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateEditingTaskDto) {
    return this.editingTasksService.update(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.editingTasksService.remove(id);
    return { success: true };
  }
}
