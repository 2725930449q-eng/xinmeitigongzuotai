import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { EmptyToUndefined } from '@server/common/decorators/empty-to-undefined';

const PLATFORMS = ['douyin', 'shipinhao', 'xiaohongshu', 'bilibili'] as const;

export class BenchmarkListQueryDto {
  @IsOptional()
  @Transform(EmptyToUndefined)
  @IsString()
  accountId?: string;

  @IsOptional()
  @Transform(EmptyToUndefined)
  @IsString()
  clientId?: string;

  @IsOptional()
  @Transform(EmptyToUndefined)
  @IsIn(PLATFORMS)
  platform?: string;

  @IsOptional()
  @Transform(EmptyToUndefined)
  @IsString()
  @MaxLength(100)
  keyword?: string;

  @IsOptional()
  @Transform(({ value }) => (value === 'true' || value === '1' || value === true ? true : undefined))
  @IsBoolean()
  includeInactive?: boolean;
}

export class CreateBenchmarkAccountDto {
  @IsString()
  @IsNotEmpty({ message: '请选择要关联的当前运营账号' })
  accountId!: string;

  @IsString()
  @IsIn(PLATFORMS, { message: '平台仅支持抖音 / 视频号 / 小红书 / B站' })
  platform!: string;

  @IsString()
  @IsNotEmpty({ message: '请填写对标账号昵称' })
  @MaxLength(200)
  nickname!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  profileUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  bio?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000000000)
  followers?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000000000)
  worksCount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  industry?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  remark?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateBenchmarkAccountDto {
  @IsOptional()
  @IsString()
  @IsIn(PLATFORMS, { message: '平台仅支持抖音 / 视频号 / 小红书 / B站' })
  platform?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  nickname?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  profileUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  bio?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000000000)
  followers?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000000000)
  worksCount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  industry?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  remark?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateBenchmarkWorkDto {
  @IsString()
  @IsNotEmpty({ message: '请填写作品标题' })
  @MaxLength(500)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  publishedAt?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000000)
  plays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000000)
  likes?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000000)
  comments?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000000)
  shares?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000000)
  collects?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  durationSeconds?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  url?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  hook?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  summary?: string;

  @IsOptional()
  @IsBoolean()
  isHighPerformance?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class UpdateBenchmarkWorkDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  publishedAt?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000000)
  plays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000000)
  likes?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000000)
  comments?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000000)
  shares?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10000000000)
  collects?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  durationSeconds?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  url?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  hook?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  summary?: string;

  @IsOptional()
  @IsBoolean()
  isHighPerformance?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}
