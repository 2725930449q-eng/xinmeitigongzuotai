import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { PlanningDocsService } from './planning-docs.service';
import {
  StartPlanningDto,
  PlanningChatDto,
  UpdatePlanningDocDto,
  PlanningDocQueryDto,
  RollbackPlanningDto,
} from './planning-docs.dto';
import type {
  ContentPlanningDoc,
  ContentPlanningDocListResponse,
  ContentPlanningStartResponse,
  ContentPlanningMessageListResponse,
  ContentPlanningTopicQuota,
  PlanningVersionListResponse,
  PlanningRollbackResponse,
} from '@shared/api.interface';

@Controller('api/planning-docs')
export class PlanningDocsController {
  constructor(
    private readonly planningDocsService: PlanningDocsService,
  ) {}

  @Get()
  async list(
    @Query() query: PlanningDocQueryDto,
  ): Promise<ContentPlanningDocListResponse> {
    return this.planningDocsService.list(query);
  }

  @Get(':id/topic-quotas')
  async getTopicQuotas(
    @Param('id') id: string,
  ): Promise<{ items: ContentPlanningTopicQuota[] }> {
    const items = await this.planningDocsService.getTopicQuotas(id);
    return { items };
  }

  @Get(':id/versions')
  async getVersions(
    @Param('id') id: string,
  ): Promise<PlanningVersionListResponse> {
    return this.planningDocsService.getVersions(id);
  }

  @Post(':id/rollback')
  async rollback(
    @Param('id') id: string,
    @Body() dto: RollbackPlanningDto,
  ): Promise<PlanningRollbackResponse> {
    return this.planningDocsService.rollback(id, dto);
  }

  @Get(':id')
  async detail(@Param('id') id: string): Promise<ContentPlanningDoc> {
    return this.planningDocsService.detail(id);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdatePlanningDocDto,
  ): Promise<ContentPlanningDoc> {
    return this.planningDocsService.update(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string): Promise<void> {
    return this.planningDocsService.remove(id);
  }

  // ========== 对话式内容规划生成 ==========

  @Post('start')
  async startPlanning(
    @Body() dto: StartPlanningDto,
  ): Promise<ContentPlanningStartResponse> {
    return this.planningDocsService.startPlanning(dto);
  }

  @Get('conversation/:id/messages')
  async getConversationMessages(
    @Param('id') id: string,
  ): Promise<ContentPlanningMessageListResponse> {
    return this.planningDocsService.getConversationMessages(id);
  }

  @Post('conversation/:id/chat/stream')
  async conversationChatStream(
    @Param('id') id: string,
    @Body() dto: PlanningChatDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.planningDocsService.conversationChatStream(
      id,
      dto.message,
      res,
      dto.currentPlanningData,
    );
  }
}
