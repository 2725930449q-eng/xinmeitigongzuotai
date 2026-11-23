import {
  IsString,
  IsOptional,
  IsArray,
  IsInt,
  Min,
  Max,
  IsIn,
  IsObject,
  IsBoolean,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { WORKFLOW_STATUSES } from '@shared/api.interface';

export class StartPlanningDto {
  @IsString()
  planId!: string;

  @IsString()
  accountId!: string;

  @IsOptional()
  @IsString()
  baseVersionId?: string;

  @IsOptional()
  @IsString()
  iterationNote?: string;
}

export class IteratePlanningDto {
  @IsString()
  baseVersionId!: string;

  @IsOptional()
  @IsString()
  iterationNote?: string;
}

export class RollbackPlanningDto {
  @IsString()
  targetVersionId!: string;

  @IsOptional()
  @IsString()
  iterationNote?: string;
}

export class PlanningChatDto {
  @IsString()
  message!: string;

  @IsOptional()
  @IsObject()
  currentPlanningData?: Record<string, unknown>;
}

export class UpdatePlanningDocDto {
  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  summary?: string;

  @IsOptional()
  @IsObject()
  publishRhythm?: Record<string, unknown>;

  @IsOptional()
  @Type(() => Object)
  @IsArray()
  stagePlans?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsString()
  contentCalendar?: string;

  @IsOptional()
  @Type(() => Object)
  @IsArray()
  topicQuotas?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsString()
  pendingItems?: string;

  @IsOptional()
  @IsString()
  executionNotes?: string;

  @IsOptional()
  @IsString()
  @IsIn(WORKFLOW_STATUSES)
  status?:
    | 'pending'
    | 'in_progress'
    | 'completed'
    | 'approved'
    | 'published'
    | 'archived';
}

export class PlanningDocQueryDto {
  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsString()
  planId?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsString()
  accountId?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsString()
  @IsIn(WORKFLOW_STATUSES)
  status?:
    | 'pending'
    | 'in_progress'
    | 'completed'
    | 'approved'
    | 'published'
    | 'archived';

  @IsOptional()
  @Transform(({ obj, key }) =>
    obj[key] === 'true' ? true : obj[key] === 'false' ? false : obj[key],
  )
  @IsBoolean()
  includeHistory?: boolean;
}
