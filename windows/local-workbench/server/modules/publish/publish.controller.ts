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
import { PublishService } from './publish.service';
import {
  CreatePublishDto,
  PublishQueryDto,
  UpdatePublishDto,
} from './publish.dto';

@Controller('api/publish')
export class PublishController {
  constructor(private readonly publishService: PublishService) {}

  @Get()
  async getList(@Query() query: PublishQueryDto) {
    return this.publishService.getList(query);
  }

  @Get('actual-stats')
  actual(@Query() query: Record<string, string>) { return this.publishService.actualStats(query); }

  @Get(':id')
  async getById(@Param('id') id: string) {
    return this.publishService.getById(id);
  }

  @Post()
  async create(@Body() dto: CreatePublishDto) {
    return this.publishService.create(dto);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdatePublishDto) {
    return this.publishService.update(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.publishService.remove(id);
    return { success: true };
  }

  @Post(':id/approve')
  async approve(@Param('id') id: string) {
    return this.publishService.approve(id);
  }

  @Post(':id/publish')
  async publish(@Param('id') id: string) {
    return this.publishService.markPublished(id);
  }
}
