import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
} from '@nestjs/common';
import { TopicsService } from './topics.service';
import {
  CreateTopicDto,
  UpdateTopicDto,
  TopicQueryDto,
  GenerateTopicDto,
  BulkTopicStatusDto,
} from './topics.dto';
import type { Topic, TopicListResponse, TopicGenerateResponse } from '@shared/api.interface';

@Controller('api/topics')
export class TopicsController {
  constructor(private readonly topicsService: TopicsService) {}

  @Get()
  async list(@Query() query: TopicQueryDto): Promise<TopicListResponse> {
    return this.topicsService.list(query);
  }

  @Get(':id')
  async detail(@Param('id') id: string): Promise<Topic> {
    return this.topicsService.detail(id);
  }

  @Post()
  async create(@Body() dto: CreateTopicDto): Promise<Topic> {
    return this.topicsService.create(dto);
  }

  @Delete('bulk')
  async bulkRemove(@Body() dto: { ids: string[] }): Promise<{ deleted: number }> {
    return this.topicsService.bulkRemove(dto.ids);
  }

  @Patch('bulk-status')
  async bulkStatus(@Body() dto: BulkTopicStatusDto): Promise<{ updated: number }> {
    return this.topicsService.bulkStatus(dto);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateTopicDto): Promise<Topic> {
    return this.topicsService.update(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string): Promise<void> {
    return this.topicsService.remove(id);
  }

  @Post('generate')
  async generate(@Body() dto: GenerateTopicDto): Promise<TopicGenerateResponse> {
    return this.topicsService.generate(dto);
  }
}
