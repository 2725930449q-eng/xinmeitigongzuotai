import { Transform, Type } from 'class-transformer';
import { EmptyToUndefined } from '@server/common/decorators/empty-to-undefined';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';


export class ScriptQueryDto {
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
  topicId?: string;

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
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsString()
  status?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsString()
  @IsOptional()
  scriptType?: string;
}

export class CreateScriptDto {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  topicId?: string;

  @IsUUID()
  accountId!: string;

  @IsOptional()
  @IsString()
  scriptType?: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @EmptyToUndefined()
  durationSeconds?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @EmptyToUndefined()
  shotCount?: number;

  @IsOptional()
  @IsString()
  status?: string;
}

export class UpdateScriptDto {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  topicId?: string;

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  accountId?: string;

  @IsOptional()
  @IsString()
  scriptType?: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @EmptyToUndefined()
  durationSeconds?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @EmptyToUndefined()
  shotCount?: number;

  @IsOptional()
  @IsString()
  status?: string;
}

export class AiEditScriptDto {
  @IsString()
  instruction!: string;
}

export class GenerateBatchScriptDto {
  @IsUUID('4', { each: true })
  topicIds!: string[];

  @IsOptional()
  @IsString()
  scriptType?: string;

  @IsOptional()
  @IsString()
  angle?: string;

  /** 指定开场钩子（不传则自动生成并选第一个） */
  @IsOptional()
  @IsString()
  hook?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(600)
  @EmptyToUndefined()
  durationSeconds?: number;
}

export class GenerateScriptDto {
  @IsUUID()
  topicId!: string;

  @IsOptional()
  @IsString()
  scriptType?: string;

  @IsOptional()
  @IsString()
  angle?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(600)
  @EmptyToUndefined()
  durationSeconds?: number;
}

export class SyncPerformanceDto {
  @IsOptional()
  @IsUUID()
  accountId?: string;
}
