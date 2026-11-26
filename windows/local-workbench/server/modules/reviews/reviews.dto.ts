import { Transform, Type } from 'class-transformer';
import { EmptyToUndefined } from '@server/common/decorators/empty-to-undefined';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class CreateReviewDto {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  publishId?: string;

  @IsUUID()
  accountId!: string;

  @IsString()
  period!: string;

  @IsOptional()
  @IsString()
  summary?: string;

  @IsOptional()
  @Type(() => Object)
  dataAnalysis?: Record<string, unknown>;

  @IsOptional()
  @Type(() => String)
  @IsArray()
  @IsString({ each: true })
  insights?: string[];

  @IsOptional()
  @Type(() => String)
  @IsArray()
  @IsString({ each: true })
  suggestions?: string[];
}

export class UpdateReviewDto {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  publishId?: string;

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  accountId?: string;

  @IsOptional()
  @IsString()
  period?: string;

  @IsOptional()
  @IsString()
  summary?: string;

  @IsOptional()
  @Type(() => Object)
  dataAnalysis?: Record<string, unknown>;

  @IsOptional()
  @Type(() => String)
  @IsArray()
  @IsString({ each: true })
  insights?: string[];

  @IsOptional()
  @Type(() => String)
  @IsArray()
  @IsString({ each: true })
  suggestions?: string[];
}

export class ReviewQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @EmptyToUndefined()
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @EmptyToUndefined()
  pageSize?: number = 10;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsUUID()
  accountId?: string;
}

export class GenerateReviewDto {
  @IsUUID()
  accountId!: string;

  @IsString()
  period!: string;

  @IsString()
  startDate!: string;

  @IsString()
  endDate!: string;
}
