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
import { ReviewsService } from './reviews.service';
import {
  CreateReviewDto,
  GenerateReviewDto,
  ReviewQueryDto,
  UpdateReviewDto,
} from './reviews.dto';

@Controller('api/reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get()
  async getList(@Query() query: ReviewQueryDto) {
    return this.reviewsService.getList(query);
  }

  @Get(':id')
  async getById(@Param('id') id: string) {
    return this.reviewsService.getById(id);
  }

  @Post()
  async create(@Body() dto: CreateReviewDto) {
    return this.reviewsService.create(dto);
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateReviewDto) {
    return this.reviewsService.update(id, dto);
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.reviewsService.remove(id);
    return { success: true };
  }

  @Post('generate')
  async generate(@Body() dto: GenerateReviewDto) {
    return this.reviewsService.generate(dto);
  }
}
