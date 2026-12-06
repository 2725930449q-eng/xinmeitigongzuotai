import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';

import { WritingMethodsService } from './writing-methods.service';
import { ListWritingMethodQueryDto, UpsertWritingMethodDto } from './writing-methods.dto';

@Controller('api/writing-methods')
export class WritingMethodsController {
  constructor(private readonly methods: WritingMethodsService) {}

  @Get()
  async list() {
    return this.methods.list();
  }

  /** 解析某个账号/客户实际生效的方法论 */
  @Get('effective')
  async effective(@Query() query: ListWritingMethodQueryDto) {
    const resolved = await this.methods.resolve(query.accountId, query.clientId);
    return resolved;
  }

  @Post()
  async upsert(@Body() dto: UpsertWritingMethodDto) {
    return this.methods.upsert(dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    return this.methods.remove(id);
  }
}
