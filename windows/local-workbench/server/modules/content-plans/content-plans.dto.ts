import {
  IsString,
  IsOptional,
  IsArray,
  IsInt,
  Min,
  Max,
  IsIn,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { WORKFLOW_STATUSES } from '@shared/api.interface';

import { EmptyToUndefined } from '@server/common/decorators/empty-to-undefined';
export class CreateContentPlanDto {
  @IsString()
  planId!: string;

  @IsString()
  accountId!: string;

  @IsString()
  stageName!: string;

  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  endDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @EmptyToUndefined()
  contentQuota?: number;

  @IsOptional()
  @Type(() => Object)
  @IsArray()
  contentMix?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsString()
  status?: string;
}

export class UpdateContentPlanDto {
  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  stageName?: string;

  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  endDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @EmptyToUndefined()
  contentQuota?: number;

  @IsOptional()
  @Type(() => Object)
  @IsArray()
  contentMix?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsString()
  @IsIn(WORKFLOW_STATUSES)
  status?: 'pending' | 'in_progress' | 'completed' | 'approved' | 'published' | 'archived';
}

export class ContentPlanQueryDto {
  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @EmptyToUndefined()
  page?: number;

  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @EmptyToUndefined()
  pageSize?: number;

  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @IsString()
  planId?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @IsString()
  accountId?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @IsString()
  @IsIn(WORKFLOW_STATUSES)
  status?: 'pending' | 'in_progress' | 'completed' | 'approved' | 'published' | 'archived';
}
