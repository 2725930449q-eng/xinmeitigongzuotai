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
import { PlansService } from './plans.service';
import {
  CreatePlanDto,
  UpdatePlanDto,
  PlanQueryDto,
  GeneratePlanDto,
  PlanAssistantChatDto,
  StartConversationDto,
  ConversationChatDto,
} from './plans.dto';
import type {
  Plan,
  PlanListResponse,
  PlanGenerateResponse,
  PlanAssistantChatResponse,
  PlanConversationStartResponse,
  PlanConversationChatResponse,
  PlanConversationGenerateResponse,
  PlanConversationMessageListResponse,
} from '@shared/api.interface';

@Controller('api/plans')
export class PlansController {
  constructor(private readonly plansService: PlansService) {}

  @Get()
  async list(@Query() query: PlanQueryDto): Promise<PlanListResponse> {
    return this.plansService.list(query);
  }

  @Get(':id')
  async detail(@Param('id') id: string): Promise<Plan> {
    return this.plansService.detail(id);
  }

  @Post()
  async create(@Body() dto: CreatePlanDto): Promise<Plan> {
    return this.plansService.create(dto);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdatePlanDto): Promise<Plan> {
    return this.plansService.update(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string): Promise<void> {
    return this.plansService.remove(id);
  }

  @Post('generate')
  async generate(@Body() dto: GeneratePlanDto): Promise<PlanGenerateResponse> {
    return this.plansService.generate(dto);
  }

  @Post(':id/assistant/chat')
  async assistantChat(
    @Param('id') id: string,
    @Body() dto: PlanAssistantChatDto,
  ): Promise<PlanAssistantChatResponse> {
    return this.plansService.assistantChat(id, dto);
  }

  // ========== 对话式方案生成（Conversation）==========

  @Post('conversation/start')
  async startConversation(
    @Body() dto: StartConversationDto,
  ): Promise<PlanConversationStartResponse> {
    return this.plansService.startConversation(dto);
  }

  @Post('conversation/:id/chat')
  async conversationChat(
    @Param('id') id: string,
    @Body() dto: ConversationChatDto,
  ): Promise<PlanConversationChatResponse> {
    return this.plansService.conversationChat(id, dto);
  }

  @Post('conversation/:id/chat/stream')
  async conversationChatStream(
    @Param('id') id: string,
    @Body() dto: ConversationChatDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.plansService.conversationChatStream(
      id,
      dto.message,
      res,
      dto.currentPlanData,
    );
  }

  @Post('conversation/:id/generate')
  async conversationGenerate(
    @Param('id') id: string,
  ): Promise<PlanConversationGenerateResponse> {
    return this.plansService.conversationGenerate(id);
  }

  @Get('conversation/:id/messages')
  async getConversationMessages(
    @Param('id') id: string,
  ): Promise<PlanConversationMessageListResponse> {
    return this.plansService.getConversationMessages(id);
  }
}
