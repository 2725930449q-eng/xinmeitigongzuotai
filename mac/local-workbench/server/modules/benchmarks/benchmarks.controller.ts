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
import { BenchmarksService } from './benchmarks.service';
import {
  BenchmarkListQueryDto,
  CreateBenchmarkAccountDto,
  CreateBenchmarkWorkDto,
  UpdateBenchmarkAccountDto,
  UpdateBenchmarkWorkDto,
} from './benchmarks.dto';

@Controller('api/benchmarks')
export class BenchmarksController {
  constructor(private readonly service: BenchmarksService) {}

  @Get()
  async list(@Query() query: BenchmarkListQueryDto) {
    const items = await this.service.list(query ?? {});
    return { items, total: items.length };
  }

  @Post()
  async create(@Body() dto: CreateBenchmarkAccountDto) {
    return this.service.createAccount(dto);
  }

  @Get(':id')
  async detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(id);
  }

  @Patch(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBenchmarkAccountDto) {
    return this.service.updateAccount(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.removeAccount(id);
  }

  @Get(':id/works')
  async works(@Param('id', ParseUUIDPipe) id: string) {
    const { account, works } = await this.service.detail(id);
    return { account, items: works, total: works.length };
  }

  @Post(':id/works')
  async createWork(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateBenchmarkWorkDto) {
    return this.service.createWork(id, dto);
  }
}

@Controller('api/benchmark-works')
export class BenchmarkWorksController {
  constructor(private readonly service: BenchmarksService) {}

  @Patch(':workId')
  async update(@Param('workId', ParseUUIDPipe) workId: string, @Body() dto: UpdateBenchmarkWorkDto) {
    return this.service.updateWork(workId, dto);
  }

  @Delete(':workId')
  async remove(@Param('workId', ParseUUIDPipe) workId: string) {
    return this.service.removeWork(workId);
  }
}
