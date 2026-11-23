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
import { ScriptsService } from './scripts.service';
import {
  CreateScriptDto,
  GenerateScriptDto,
  GenerateBatchScriptDto,
  ScriptQueryDto,
  UpdateScriptDto,
  AiEditScriptDto,
} from './scripts.dto';

@Controller('api/scripts')
export class ScriptsController {
  constructor(private readonly scriptsService: ScriptsService) {}

  @Get()
  async findAll(@Query() query: ScriptQueryDto) {
    return this.scriptsService.findAll(query);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.scriptsService.findOne(id);
  }

  @Post()
  async create(@Body() dto: CreateScriptDto) {
    return this.scriptsService.create(dto);
  }

  @Post(':id/ai-edit')
  async aiEdit(@Param('id') id: string, @Body() dto: AiEditScriptDto) {
    return this.scriptsService.aiEdit(id, dto.instruction);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateScriptDto) {
    return this.scriptsService.update(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.scriptsService.remove(id);
    return { success: true };
  }

  @Post('generate-batch')
  async generateBatch(@Body() dto: GenerateBatchScriptDto) {
    return this.scriptsService.generateBatch(dto);
  }

  @Post('generate')
  async generate(@Body() dto: GenerateScriptDto) {
    return this.scriptsService.generate(dto);
  }
}
