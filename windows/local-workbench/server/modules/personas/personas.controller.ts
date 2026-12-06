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

import { PersonasService } from './personas.service';
import {
  BindPersonaAccountsDto,
  CreatePersonaDto,
  CreatePersonaSourceDto,
  UpdateEpisodeDto,
  UpdatePersonaDto,
} from './personas.dto';

@Controller('api/personas')
export class PersonasController {
  constructor(private readonly personas: PersonasService) {}

  @Get()
  async list() {
    return this.personas.list();
  }

  @Post()
  async create(@Body() dto: CreatePersonaDto) {
    return this.personas.create(dto);
  }

  /** 素材状态（放在 :id 之前，避免被当作人物 id） */
  @Get('sources/:sourceId')
  async getSource(@Param('sourceId') sourceId: string) {
    return this.personas.getSource(sourceId);
  }

  @Get('episodes/:episodeId/angles')
  async placeholderAngles(@Param('episodeId') episodeId: string) {
    return { episodeId, message: '请用 POST 生成选题角度' };
  }

  @Post('episodes/:episodeId/angles')
  async generateAngles(@Param('episodeId') episodeId: string) {
    return this.personas.generateAngles(episodeId);
  }

  @Patch('episodes/:episodeId')
  async updateEpisode(
    @Param('episodeId') episodeId: string,
    @Body() dto: UpdateEpisodeDto,
  ) {
    return this.personas.updateEpisode(episodeId, dto);
  }

  @Delete('episodes/:episodeId')
  async removeEpisode(@Param('episodeId') episodeId: string) {
    return this.personas.removeEpisode(episodeId);
  }

  @Get(':id')
  async getById(@Param('id') id: string) {
    return this.personas.getById(id);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdatePersonaDto) {
    return this.personas.update(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    return this.personas.remove(id);
  }

  @Get(':id/sources')
  async listSources(@Param('id') id: string) {
    return this.personas.listSources(id);
  }

  @Post(':id/sources')
  async createSource(
    @Param('id') id: string,
    @Body() dto: CreatePersonaSourceDto,
  ) {
    return this.personas.createSource(id, dto);
  }

  @Get(':id/episodes')
  async listEpisodes(
    @Param('id') id: string,
    @Query('visibility') visibility?: string,
  ) {
    return this.personas.listEpisodes(id, visibility);
  }

  @Get(':id/quotes')
  async listQuotes(@Param('id') id: string) {
    return this.personas.listQuotes(id);
  }

  @Post(':id/rebuild')
  async rebuild(@Param('id') id: string) {
    return this.personas.rebuildCard(id);
  }

  @Post(':id/bind-accounts')
  async bindAccounts(@Param('id') id: string, @Body() dto: BindPersonaAccountsDto) {
    return this.personas.bindAccounts(id, dto);
  }
}
