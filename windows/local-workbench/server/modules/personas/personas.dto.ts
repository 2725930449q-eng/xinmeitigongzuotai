import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';

/** 新建/编辑人物 */
export class CreatePersonaDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  role?: string;

  @IsOptional()
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @IsString()
  positioning?: string;
}

export class UpdatePersonaDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  role?: string;

  @IsOptional()
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @IsString()
  positioning?: string;

  @IsOptional()
  @IsString()
  summary?: string;
}

/** 导入素材：粘贴转写文本 */
export class CreatePersonaSourceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsString()
  @MinLength(20)
  rawText!: string;

  /** 主人物的说话人标签，例如「发言人1」；留空表示全文都是他说的 */
  @IsOptional()
  @IsString()
  @MaxLength(50)
  mainSpeaker?: string;

  /** ISO 时间，会议发生时间 */
  @IsOptional()
  @IsString()
  occurredAt?: string;

  @IsOptional()
  @IsIn(['text', 'audio'])
  kind?: 'text' | 'audio';
}

/** 绑定账号 */
export class BindPersonaAccountsDto {
  @IsArray()
  @IsUUID('4', { each: true })
  accountIds!: string[];

  /** 可选：把某个已选账号设为主要出镜人物（该账号下本人物志设为主要） */
  @IsOptional()
  @IsUUID()
  primaryAccountId?: string | null;
}

/** 事件可公开度调整 */
export class UpdateEpisodeDto {
  @IsOptional()
  @IsIn(['public', 'abstract', 'internal'])
  visibility?: 'public' | 'abstract' | 'internal';

  @IsOptional()
  @IsString()
  scene?: string;

  @IsOptional()
  @IsString()
  action?: string;

  @IsOptional()
  @IsString()
  basis?: string;

  @IsOptional()
  @IsString()
  lesson?: string;

  @IsOptional()
  @IsBoolean()
  @Type(() => Boolean)
  pinned?: boolean;
}
