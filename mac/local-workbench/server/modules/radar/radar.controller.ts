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

import { RadarService } from './radar.service';
import {
  CollectRadarDto,
  CreateRadarKeywordDto,
  RadarItemQueryDto,
  ToTopicDto,
  UpdateRadarItemDto,
  UpdateRadarKeywordDto,
} from './radar.dto';

@Controller('api/radar')
export class RadarController {
  constructor(private readonly radar: RadarService) {}

  // ---------- 关键词 ----------
  @Get('keywords')
  async listKeywords() {
    return this.radar.listKeywords();
  }

  @Post('keywords')
  async createKeyword(@Body() dto: CreateRadarKeywordDto) {
    return this.radar.createKeyword(dto);
  }

  @Patch('keywords/:id')
  async updateKeyword(@Param('id') id: string, @Body() dto: UpdateRadarKeywordDto) {
    return this.radar.updateKeyword(id, dto);
  }

  @Delete('keywords/:id')
  async removeKeyword(@Param('id') id: string) {
    return this.radar.removeKeyword(id);
  }

  // ---------- 采集 ----------
  @Post('collect')
  async collect(@Body() dto: CollectRadarDto) {
    return this.radar.collect(dto);
  }

  // ---------- 热点 ----------
  @Get('items')
  async listItems(@Query() query: RadarItemQueryDto) {
    return this.radar.listItems(query);
  }

  @Patch('items/:id')
  async updateItem(@Param('id') id: string, @Body() dto: UpdateRadarItemDto) {
    return this.radar.updateItem(id, dto);
  }

  @Post('items/:id/angles')
  async generateAngles(@Param('id') id: string) {
    return this.radar.generateAngles(id);
  }

  @Post('items/:id/to-topic')
  async toTopic(@Param('id') id: string, @Body() dto: ToTopicDto) {
    return this.radar.toTopic(id, dto);
  }
}
