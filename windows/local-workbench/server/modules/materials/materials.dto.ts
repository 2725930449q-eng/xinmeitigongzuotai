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

export class MaterialQueryDto {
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
  scriptId?: string;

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
  @IsString()
  status?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsString()
  type?: string;
}

export class CreateMaterialDto {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  scriptId?: string;

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  topicId?: string;

  @IsUUID()
  accountId!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  url?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  status?: string;
}

export class UpdateMaterialDto {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  scriptId?: string;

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
  name?: string;

  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  url?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  status?: string;
}
