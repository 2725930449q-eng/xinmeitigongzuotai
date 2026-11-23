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
import { ContentPlansService } from './content-plans.service';
import {
  CreateContentPlanDto,
  UpdateContentPlanDto,
  ContentPlanQueryDto,
} from './content-plans.dto';
import type { ContentPlan, ContentPlanListResponse } from '@shared/api.interface';

@Controller('api/content-plans')
export class ContentPlansController {
  constructor(private readonly contentPlansService: ContentPlansService) {}

  @Get()
  async list(@Query() query: ContentPlanQueryDto): Promise<ContentPlanListResponse> {
    return this.contentPlansService.list(query);
  }

  @Get(':id')
  async detail(@Param('id') id: string): Promise<ContentPlan> {
    return this.contentPlansService.detail(id);
  }

  @Post()
  async create(@Body() dto: CreateContentPlanDto): Promise<ContentPlan> {
    return this.contentPlansService.create(dto);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateContentPlanDto,
  ): Promise<ContentPlan> {
    return this.contentPlansService.update(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string): Promise<void> {
    return this.contentPlansService.remove(id);
  }
}
