import { Transform, Type } from 'class-transformer';
import { EmptyToUndefined } from '@server/common/decorators/empty-to-undefined';
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

const PUBLISH_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'scheduled',
  'published',
  'failed',
] as const;

export class CreatePublishDto {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  scriptId?: string;

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  topicId?: string;

  @IsUUID()
  accountId!: string;

  @IsOptional()
  @Type(() => String)
  @IsArray()
  @IsString({ each: true })
  platforms?: string[];

  @IsOptional()
  @IsString()
  scheduledTime?: string;

  @IsOptional()
  @IsIn(PUBLISH_STATUSES)
  status?: 'draft' | 'pending_approval' | 'approved' | 'scheduled' | 'published' | 'failed';

  @IsOptional()
  @Type(() => Object)
  publishData?: Record<string, unknown>;
}

export class UpdatePublishDto {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  scriptId?: string;

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  topicId?: string;

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  accountId?: string;

  @IsOptional()
  @Type(() => String)
  @IsArray()
  @IsString({ each: true })
  platforms?: string[];

  @IsOptional()
  @IsString()
  scheduledTime?: string;

  @IsOptional()
  @IsIn(PUBLISH_STATUSES)
  status?: 'draft' | 'pending_approval' | 'approved' | 'scheduled' | 'published' | 'failed';

  @IsOptional()
  @Type(() => Object)
  publishData?: Record<string, unknown>;
}

export class PublishQueryDto {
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

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsIn(PUBLISH_STATUSES)
  status?: 'draft' | 'pending_approval' | 'approved' | 'scheduled' | 'published' | 'failed';

  @IsOptional()
  @Transform(({ obj, key, value }) => obj[key] === '' ? undefined : value)
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) => obj[key] === '' ? undefined : value)
  @IsString()
  @IsIn(['douyin', 'shipinhao', 'xiaohongshu', 'bilibili'])
  platform?: string;
}
