import { Transform, Type } from 'class-transformer';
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
  scriptId?: string;

  @IsOptional()
  @IsUUID()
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
  scriptId?: string;

  @IsOptional()
  @IsUUID()
  topicId?: string;

  @IsOptional()
  @IsUUID()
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
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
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
}
