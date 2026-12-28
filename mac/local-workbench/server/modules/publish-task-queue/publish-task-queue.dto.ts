/* eslint-disable @darraghor/nestjs-typed/validated-non-primitive-property-needs-type-decorator -- 平台数组已在每个元素上校验 */
import { Transform, Type } from 'class-transformer';
import { EmptyToUndefined } from '@server/common/decorators/empty-to-undefined';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  ArrayMinSize,
  Max,
  Min,
} from 'class-validator';
import type {
  AccountLoginStatusReportRequest,
  PublishTaskClaimRequest,
  PublishTaskCreateBatchRequest,
  PublishTaskCreateRequest,
  PublishTaskResult,
  PublishTaskResultUpdateRequest,
} from '@shared/api.interface';
import {
  LOGIN_STATUS_VALUES,
  TASK_QUEUE_PLATFORMS,
  TASK_QUEUE_STATUSES,
  TASK_QUEUE_VISIBILITY,
} from '@shared/api.interface';

export class PublishTaskQueueQueryDto {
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
  @IsIn(TASK_QUEUE_STATUSES)
  status?: 'pending' | 'running' | 'success' | 'failed' | 'pending_qr';

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsIn(TASK_QUEUE_PLATFORMS)
  platform?: 'douyin' | 'shipinhao';

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsUUID()
  accountId?: string;

  /** 来源筛选：account = 账号发布；guest = 临时扫码发布 */
  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsIn(['account', 'guest'])
  loginMode?: 'account' | 'guest';
}

export class CreatePublishTaskDto implements PublishTaskCreateRequest {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  accountId?: string;

  @IsIn(TASK_QUEUE_PLATFORMS)
  platform!: 'douyin' | 'shipinhao';

  @IsString()
  @IsNotEmpty()
  videoPath!: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  hashtags?: string[];

  @IsIn(TASK_QUEUE_VISIBILITY)
  visibility!: 'public' | 'private';

  @IsOptional()
  @IsISO8601()
  @EmptyToUndefined()
  scheduledTime?: string;
}

export class CreatePublishTaskBatchDto implements PublishTaskCreateBatchRequest {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  accountId?: string;

  /** account = 绑定账号档案；guest = 临时扫码发布 */
  @IsOptional()
  @IsIn(['account', 'guest'])
  mode?: 'account' | 'guest';

  @IsArray()
  @ArrayMinSize(1)
  @IsIn(TASK_QUEUE_PLATFORMS, { each: true })
  platforms!: ('douyin' | 'shipinhao')[]; // eslint-disable-line @darraghor/nestjs-typed/validated-non-primitive-property-needs-type-decorator

  @IsString()
  @IsNotEmpty()
  videoPath!: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsOptional()
  @IsString()
  @EmptyToUndefined()
  description?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  hashtags?: string[];

  @IsIn(TASK_QUEUE_VISIBILITY)
  visibility!: 'public' | 'private';

  @IsOptional()
  @IsISO8601()
  @EmptyToUndefined()
  scheduledTime?: string;

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  topicId?: string;

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  scriptId?: string;

  @IsOptional()
  @IsBoolean()
  drill?: boolean;

  /** 重复任务确认后置 true，跳过重复提醒 */
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  /** 来自排期提醒：关联排期日期 YYYY-MM-DD 与槽位序号 */
  @IsOptional()
  @IsString()
  scheduleDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(99)
  scheduleSlotIndex?: number;

  /** 幂等键：重复提交返回同一任务，不产生重复发布 */
  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  /** 主动新增的额外发布，不抵消计划内排期需求 */
  @IsOptional()
  @IsBoolean()
  isExtra?: boolean;
}

export class ClaimPublishTaskDto implements PublishTaskClaimRequest {
  @IsOptional()
  @IsIn(TASK_QUEUE_PLATFORMS)
  platform?: 'douyin' | 'shipinhao';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  @EmptyToUndefined()
  limit?: number = 5;

  @IsOptional()
  @IsString()
  workerId?: string;
}

export class UpdatePublishTaskResultDto
  implements PublishTaskResultUpdateRequest
{
  @IsOptional()
  @IsIn(TASK_QUEUE_STATUSES)
  status?: 'pending' | 'running' | 'success' | 'failed' | 'pending_qr';

  @IsOptional()
  @IsObject()
  @Type(() => Object)
  result?: PublishTaskResult;

  @IsOptional()
  @IsString()
  failureReason?: string;
}

export class ReportLoginStatusDto implements AccountLoginStatusReportRequest {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  accountId?: string;

  @IsIn(TASK_QUEUE_PLATFORMS)
  platform!: 'douyin' | 'shipinhao';

  @IsIn(LOGIN_STATUS_VALUES)
  status!: 'logged_in' | 'pending_qr' | 'unknown';

  @IsOptional()
  @IsString()
  remark?: string;
}

export class LoginStatusQueryDto {
  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsIn(TASK_QUEUE_PLATFORMS)
  platform?: 'douyin' | 'shipinhao';
}
