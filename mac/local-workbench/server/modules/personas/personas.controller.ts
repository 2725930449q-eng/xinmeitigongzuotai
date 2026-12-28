import {
  UploadedFile,
  UseInterceptors,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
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
  async list(@Query('clientId') clientId?: string) {
    return this.personas.list(clientId);
  }

  @Post()
  async create(@Body() dto: CreatePersonaDto) {
    return this.personas.create(dto);
  }

  /** 素材状态（放在 :id 之前，避免被当作人物 id） */

  @Get('audio-options')
  audioOptions() { return this.personas.audioOptions(); }

  @Post(':id/audio')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, callback) => {
          const base = process.env.LOCAL_STORAGE_DIR || join(process.cwd(), 'data', 'uploads');
          const dir = join(base, 'persona-audio');
          try {
            mkdirSync(dir, { recursive: true });
            callback(null, dir);
          } catch (error) {
            callback(error as Error, dir);
          }
        },
        filename: (_req, file, callback) => callback(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
      }),
      limits: { fileSize: 500 * 1024 * 1024 },
    }),
  )
  async uploadAudio(
    @Param('id') id: string,
    @UploadedFile() file: { path: string; originalname: string; size: number },
    @Body() body: { title?: string; kind?: string; destination?: string; retry?: string },
  ) {
    return this.personas.createSourceFromAudio(id, file, { ...(body ?? {}), retry: body?.retry === 'yes' });
  }

  @Post('sources/:sourceId/distill')
  async distillSource(@Param('sourceId') sourceId: string, @Body() body: { mainSpeaker?: string }) {
    return this.personas.distillSource(sourceId, body?.mainSpeaker);
  }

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
