import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateRadarKeywordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  keyword!: string;

  @IsOptional()
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;
}

export class UpdateRadarKeywordDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  keyword?: string;

  @IsOptional()
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @IsUUID()
  accountId?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class CollectRadarDto {
  /** 不传则跑全部启用的关键词 */
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  keywordIds?: string[];

  /** 只收最近 N 天的内容，默认 7 天 */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  @Type(() => Number)
  days?: number;
}

export class RadarItemQueryDto {
  @IsOptional()
  @IsIn(['new', 'used', 'ignored'])
  status?: 'new' | 'used' | 'ignored';

  @IsOptional()
  @IsUUID()
  keywordId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  @Type(() => Number)
  days?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  @Type(() => Number)
  limit?: number;
}

export class UpdateRadarItemDto {
  @IsOptional()
  @IsIn(['new', 'used', 'ignored'])
  status?: 'new' | 'used' | 'ignored';
}

export class ToTopicDto {
  @IsUUID()
  accountId!: string;

  @IsOptional()
  @IsUUID()
  contentPlanId?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(255)
  title!: string;

  @IsOptional()
  @IsString()
  coreHook?: string;

  @IsOptional()
  @IsString()
  contentFormat?: string;
}
