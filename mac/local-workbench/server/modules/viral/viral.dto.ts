import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateViralTextDto {
  @IsString()
  @MinLength(2)
  @MaxLength(300)
  title!: string;

  @IsIn(['douyin', 'shipinhao', 'xiaohongshu', 'other'])
  platform!: 'douyin' | 'shipinhao' | 'xiaohongshu' | 'other';

  @IsString()
  @MinLength(30)
  content!: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsOptional()
  @IsObject()
  metrics?: Record<string, unknown>;
}

export class CreateViralVideoDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsIn(['douyin', 'shipinhao', 'xiaohongshu', 'other'])
  platform?: 'douyin' | 'shipinhao' | 'xiaohongshu' | 'other';

  @IsOptional()
  @IsUUID()
  accountId?: string;
}

export class UpdateViralWorkDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsIn(['douyin', 'shipinhao', 'xiaohongshu', 'other'])
  platform?: 'douyin' | 'shipinhao' | 'xiaohongshu' | 'other';

  /** 手动补录或修正文案（视频转写不理想时） */
  @IsOptional()
  @IsString()
  transcript?: string;

  @IsOptional()
  @IsObject()
  metrics?: Record<string, unknown>;
}

export class ViralMetricsDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  plays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  likes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  comments?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  shares?: number;
}

export class FromScriptDto {
  @IsUUID()
  scriptId!: string;
}

export class ApplyMethodDto {
  @IsIn(['system', 'client', 'account'])
  scope!: 'system' | 'client' | 'account';

  @IsOptional()
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;
}
