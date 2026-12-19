import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  ACCOUNT_MEMORY_CATEGORIES,
  ACCOUNT_MEMORY_STATUSES,
} from '@shared/api.interface';

const CATEGORY_VALUES = [...ACCOUNT_MEMORY_CATEGORIES];
const STATUS_VALUES = [...ACCOUNT_MEMORY_STATUSES];

export class AccountMemoryQueryDto {
  @IsOptional()
  @IsIn(STATUS_VALUES)
  status?: string;
}

export class CreateAccountMemoryDto {
  @IsIn(CATEGORY_VALUES, { message: 'category 只允许 strategy / preference / taboo / fact / diff_learning' })
  category!: string;

  @IsString()
  @IsNotEmpty({ message: '记忆内容不能为空' })
  @MaxLength(1000, { message: '单条记忆不超过 1000 字' })
  content!: string;

  @IsOptional()
  @IsBoolean()
  pinned?: boolean;
}

export class UpdateAccountMemoryDto {
  @IsOptional()
  @IsIn(CATEGORY_VALUES, { message: 'category 只允许 strategy / preference / taboo / fact / diff_learning' })
  category?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: '记忆内容不能为空' })
  @MaxLength(1000, { message: '单条记忆不超过 1000 字' })
  content?: string;

  @IsOptional()
  @IsBoolean()
  pinned?: boolean;

  @IsOptional()
  @IsIn(STATUS_VALUES, { message: 'status 只允许 pending / active / disabled' })
  status?: string;
}
