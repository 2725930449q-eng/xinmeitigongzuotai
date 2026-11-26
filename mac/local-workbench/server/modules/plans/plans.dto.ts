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

import { EmptyToUndefined } from '@server/common/decorators/empty-to-undefined';
export class CreatePlanDto {
  @IsString()
  accountId!: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  goal?: string;

  @IsOptional()
  @IsString()
  summary?: string;

  @IsOptional()
  @IsObject()
  goalBreakdown?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  audiencePlatform?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  contentSystem?: Record<string, unknown>;

  @IsOptional()
  @Type(() => Object)
  @IsArray()
  stages?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsObject()
  executionReview?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  status?: string;
}

export class UpdatePlanDto {
  @IsOptional()
  @IsString()
  accountId?: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  goal?: string;

  @IsOptional()
  @IsString()
  summary?: string;

  @IsOptional()
  @IsObject()
  goalBreakdown?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  audiencePlatform?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  contentSystem?: Record<string, unknown>;

  @IsOptional()
  @Type(() => Object)
  @IsArray()
  stages?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsObject()
  executionReview?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @IsIn(WORKFLOW_STATUSES)
  status?: 'pending' | 'in_progress' | 'completed' | 'approved' | 'published' | 'archived';
}

export class PlanQueryDto {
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
}

export class GeneratePlanDto {
  @IsString()
  accountId!: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  industry?: string;
}

export class PlanAssistantChatDto {
  @IsString()
  message!: string;

  @IsOptional()
  @Transform(({ obj, key }) => obj[key] === 'true' ? true : obj[key] === 'false' ? false : obj[key])
  @IsBoolean()
  enableWebSearch?: boolean;

  @IsOptional()
  @Type(() => Object)
  @IsArray()
  history?: Array<Record<string, unknown>>;
}

export class StartConversationDto {
  @IsString()
  accountId!: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  industry?: string;
}

export class ConversationChatDto {
  @IsString()
  message!: string;

  @IsOptional()
  @IsObject()
  currentPlanData?: Record<string, unknown>;
}
