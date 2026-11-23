import { Transform, Type } from 'class-transformer';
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
  durationSeconds?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  shotCount?: number;

  @IsOptional()
  @IsString()
  status?: string;
}

export class UpdateScriptDto {
  @IsOptional()
  @IsUUID()
  topicId?: string;

  @IsOptional()
  @IsUUID()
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
  durationSeconds?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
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

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(600)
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
  durationSeconds?: number;
}
