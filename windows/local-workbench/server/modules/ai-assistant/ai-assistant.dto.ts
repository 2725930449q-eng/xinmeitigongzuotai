import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

export class ChatDto {
  @IsOptional()
  @IsString()
  @MaxLength(200000)
  content?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  uploadIds?: string[];

  @IsOptional()
  @IsBoolean()
  webSearch?: boolean;

  @IsOptional()
  @IsString()
  @IsIn(['off', 'auto', 'on'])
  webSearchMode?: 'off' | 'auto' | 'on';

  @IsOptional()
  @IsString()
  @IsIn(['auto', 'fast', 'standard', 'deep'])
  thinkingMode?: 'auto' | 'fast' | 'standard' | 'deep';

  @IsOptional()
  @IsString()
  @MaxLength(120)
  clientRequestId?: string;

  /** 授权后继续上一轮未完成的提问（不重复保存用户消息） */
  @IsOptional()
  @IsBoolean()
  resume?: boolean;
}

export class CreateConversationDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @IsIn(['basic', 'advanced', 'open_max'])
  permissionMode?: string;

  @IsOptional()
  @IsBoolean()
  webSearch?: boolean;

  @IsOptional()
  @IsString()
  @IsIn(['off', 'auto', 'on'])
  webSearchMode?: 'off' | 'auto' | 'on';

  @IsOptional()
  @IsString()
  @IsIn(['auto', 'fast', 'standard', 'deep'])
  thinkingMode?: 'auto' | 'fast' | 'standard' | 'deep';
}

export class UpdateConversationDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @IsIn(['basic', 'advanced', 'open_max'])
  permissionMode?: string;

  @IsOptional()
  @IsBoolean()
  webSearch?: boolean;

  @IsOptional()
  @IsString()
  @IsIn(['off', 'auto', 'on'])
  webSearchMode?: 'off' | 'auto' | 'on';

  @IsOptional()
  @IsString()
  @IsIn(['auto', 'fast', 'standard', 'deep'])
  thinkingMode?: 'auto' | 'fast' | 'standard' | 'deep';
}

export class GrantDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  key!: string;

  @IsString()
  @IsIn(['this_query', 'this_session'])
  scope!: 'this_query' | 'this_session';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  messageId?: string;
}

export class ConfirmProposalDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  idempotencyKey?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  expectedHashes?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  messageId?: string;
}

export class UndoProposalDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  idempotencyKey?: string;
}

export class ListProposalsQueryDto {
  @IsOptional()
  @Transform(({ value }) => (value === '' ? undefined : value))
  @Type(() => String)
  @IsString()
  status?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}
