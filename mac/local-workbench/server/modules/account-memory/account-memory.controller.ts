import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AccountMemoryService } from './account-memory.service';
import {
  AccountMemoryQueryDto,
  CreateAccountMemoryDto,
  UpdateAccountMemoryDto,
} from './account-memory.dto';

@Controller('api/accounts/:accountId/memories')
export class AccountMemoryController {
  constructor(private readonly accountMemoryService: AccountMemoryService) {}

  /** 记忆卡列表（?status=pending|active|disabled 可选筛选） */
  @Get()
  async list(
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Query() query: AccountMemoryQueryDto,
  ) {
    const items = await this.accountMemoryService.list(accountId, query.status);
    return { items };
  }

  /** 人工新增记忆卡（默认 status=active、source=manual） */
  @Post()
  async create(
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Body() dto: CreateAccountMemoryDto,
  ) {
    return this.accountMemoryService.create(accountId, dto);
  }

  /** 编辑内容/分类/置顶/状态（pending 可一键确认 active 或停用 disabled） */
  @Patch(':id')
  async update(
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAccountMemoryDto,
  ) {
    return this.accountMemoryService.update(accountId, id, dto);
  }

  /** 删除记忆卡（同时校验账号归属） */
  @Delete(':id')
  async remove(
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.accountMemoryService.remove(accountId, id);
    return { success: true };
  }
}
