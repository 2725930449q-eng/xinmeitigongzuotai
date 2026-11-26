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
import { WORKFLOW_STATUSES, CONTENT_FORMATS } from '@shared/api.interface';

import { EmptyToUndefined } from '@server/common/decorators/empty-to-undefined';
export class CreateTopicDto {
  @IsOptional()
  @IsString()
  contentPlanId?: string;

  @IsString()
  accountId!: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  contentFormat?: string;

  @IsOptional()
  @IsString()
  coreHook?: string;

  @IsOptional()
  @IsString()
  suggestedPublishTime?: string;

  @IsOptional()
  @IsString()
  status?: string;
}

export class UpdateTopicDto {
  @IsOptional()
  @IsString()
  contentPlanId?: string;

  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  @IsIn(CONTENT_FORMATS)
  contentFormat?: string;

  @IsOptional()
  @IsString()
  coreHook?: string;

  @IsOptional()
  @IsString()
  suggestedPublishTime?: string;

  @IsOptional()
  @IsString()
  @IsIn(WORKFLOW_STATUSES)
  status?: 'pending' | 'in_progress' | 'completed' | 'approved' | 'published' | 'archived';
}

export class TopicQueryDto {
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
  contentPlanId?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @IsString()
  accountId?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @IsString()
  @IsIn(WORKFLOW_STATUSES)
  status?: 'pending' | 'in_progress' | 'completed' | 'approved' | 'published' | 'archived';

  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @IsString()
  @IsIn(CONTENT_FORMATS)
  contentFormat?: string;
}

export class BulkTopicStatusDto {
  @IsArray()
  @IsString({ each: true })
  ids!: string[];

  @IsString()
  @IsIn(WORKFLOW_STATUSES)
  status!: 'pending' | 'in_progress' | 'completed' | 'approved' | 'published' | 'archived';
}

export class GenerateTopicDto {
  @IsString()
  contentPlanId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  @EmptyToUndefined()
  count?: number;

  @IsOptional()
  @IsString()
  topicDirection?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  referenceTopics?: string[];
}
