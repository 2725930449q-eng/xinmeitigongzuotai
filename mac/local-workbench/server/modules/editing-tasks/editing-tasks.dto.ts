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

export class EditingTaskQueryDto {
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
  assignee?: string;
}

export class CreateEditingTaskDto {
  @IsUUID()
  scriptId!: string;

  @IsUUID()
  accountId!: string;

  @IsString()
  taskName!: string;

  @IsOptional()
  @IsString()
  assignee?: string;

  @IsOptional()
  @IsString()
  deadline?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  remark?: string;
}

export class UpdateEditingTaskDto {
  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  scriptId?: string;

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  accountId?: string;

  @IsOptional()
  @IsString()
  taskName?: string;

  @IsOptional()
  @IsString()
  assignee?: string;

  @IsOptional()
  @IsString()
  deadline?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  remark?: string;
}
