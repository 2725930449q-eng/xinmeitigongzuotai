import {
  IsString,
  IsOptional,
  IsArray,
  IsInt,
  Min,
  Max,
  IsIn,
  IsNotEmpty,
  IsBoolean,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { WORKFLOW_STATUSES, CONTENT_FORMATS } from '@shared/api.interface';

import { EmptyToUndefined } from '@server/common/decorators/empty-to-undefined';
export class CreateTopicDto {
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
  @IsNotEmpty({ message: '请选择所属账号（accountId）' })
  accountId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  @EmptyToUndefined()
  count?: number = 50;

  @IsOptional()
  @IsString()
  topicDirection?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  referenceTopics?: string[];
}

export class BulkTopicDislikeDto {
  @IsArray()
  @IsString({ each: true })
  ids!: string[];

  /** 用户明确选择的原因，可不传/空数组 */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  reasons?: string[];

  @IsOptional()
  @IsString()
  customNote?: string;
}

export class DislikeQueryDto {
  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === '' ? undefined : value))
  @IsString()
  accountId?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) => (obj[key] === 'true' || obj[key] === '1' ? 'true' : undefined))
  @IsString()
  includeRevoked?: string;
}

export class UpdateTopicDislikeDto {
  @IsOptional()
  @IsString()
  customNote?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
