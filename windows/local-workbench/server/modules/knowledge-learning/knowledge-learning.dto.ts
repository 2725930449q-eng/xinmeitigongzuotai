import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);

export class KnowledgeListQueryDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  status?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  sourceType?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  scope?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  category?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(100)
  keyword?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  accountId?: string;
}

export class UploadKnowledgeDto {
  @IsOptional()
  @IsString()
  destination?: string;

  @IsOptional()
  @IsIn(['yes'])
  retry?: string;
  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsString()
  @IsIn(['global', 'client', 'account', 'persona'])
  scope?: 'global' | 'client' | 'account' | 'persona';

  @IsOptional()
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsOptional()
  @IsUUID()
  personaId?: string;

  @IsOptional()
  @IsString()
  @IsIn(['platform_rule', 'course_view', 'personal_experience', 'unknown'])
  sourceOrigin?: 'platform_rule' | 'course_view' | 'personal_experience' | 'unknown';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  publisher?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  sourceDate?: string;

  /** 同一文件重复上传时仍要强制新建一份（默认 false：返回已存在记录） */
  @IsOptional()
  @Transform(({ value }) => (value === 'true' || value === '1' || value === true ? true : value === 'false' || value === '0' || value === false ? false : value))
  @IsBoolean()
  force?: boolean;
}

export class CreateTextKnowledgeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200000)
  text!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsString()
  @IsIn(['global', 'client', 'account', 'persona'])
  scope?: 'global' | 'client' | 'account' | 'persona';

  @IsOptional()
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsOptional()
  @IsUUID()
  personaId?: string;

  @IsOptional()
  @IsString()
  @IsIn(['platform_rule', 'course_view', 'personal_experience', 'unknown'])
  sourceOrigin?: 'platform_rule' | 'course_view' | 'personal_experience' | 'unknown';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  publisher?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  sourceDate?: string;
}

export class UpdateKnowledgeDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsString()
  @IsIn(['global', 'client', 'account', 'persona'])
  scope?: 'global' | 'client' | 'account' | 'persona';

  @IsOptional()
  @IsUUID()
  clientId?: string | null;

  @IsOptional()
  @IsUUID()
  accountId?: string | null;

  @IsOptional()
  @IsUUID()
  personaId?: string | null;

  @IsOptional()
  @IsString()
  @IsIn(['platform_rule', 'course_view', 'personal_experience', 'unknown'])
  sourceOrigin?: 'platform_rule' | 'course_view' | 'personal_experience' | 'unknown';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  publisher?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  sourceDate?: string;

  /** 仅用于「专属资料经人工确认转全局」接口，普通 PATCH 不允许直接改 */
  @IsOptional()
  @IsBoolean()
  scopeConfirmed?: boolean;
}

export class SearchKnowledgeQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsOptional()
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  limit?: number;

  /** 是否允许包含个人私密资料（须对应账号关联的人物志，且经过人工确认） */
  @IsOptional()
  @IsString()
  @IsIn(['true', 'false', '1', '0'])
  includePersona?: string;
}

export class RelearnKnowledgeDto {
  @IsOptional() @IsString() @MaxLength(500)
  destination?: string;
  @IsOptional() @IsBoolean()
  retry?: boolean;
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}
