import { Transform, Type } from 'class-transformer';
import {
  IsString,
  IsInt,
  IsOptional,
  Min,
  Max,
  IsNotEmpty,
  MaxLength,
  IsObject,
} from 'class-validator';
import type { ClientCreateRequest, ClientUpdateRequest, ClientDocumentCreateRequest } from '@shared/api.interface';

import { EmptyToUndefined } from '@server/common/decorators/empty-to-undefined';
export class ClientQueryDto {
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
  @IsString()
  industry?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsString()
  keyword?: string;
}

export class CreateClientDto implements ClientCreateRequest {
  @IsString()
  @IsNotEmpty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  clientName!: string;

  @IsOptional()
  @IsString()
  industry?: string;

  @IsOptional()
  @IsString()
  businessProduct?: string;

  @IsOptional()
  @IsString()
  targetAudience?: string;

  @IsOptional()
  @IsString()
  coreSellingPoints?: string;

  @IsOptional()
  @IsString()
  recentPromotionGoals?: string;

  @IsOptional()
  @IsString()
  budgetResources?: string;

  @IsOptional()
  @IsString()
  complianceTaboos?: string;

  @IsOptional()
  @IsString()
  contactPerson?: string;

  @IsOptional()
  @IsString()
  remark?: string;

  @IsOptional()
  @IsString()
  currentSituation?: string;

  @IsOptional()
  @IsString()
  targetResult?: string;

  @IsOptional()
  @IsString()
  clientThoughts?: string;
}

export class UpdateClientDto implements ClientUpdateRequest {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  clientName?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  industry?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  businessProduct?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  targetAudience?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  coreSellingPoints?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  recentPromotionGoals?: string;

  @IsOptional()
  @IsString()
  budgetResources?: string;

  @IsOptional()
  @IsString()
  complianceTaboos?: string;

  @IsOptional()
  @IsString()
  contactPerson?: string;

  @IsOptional()
  @IsString()
  remark?: string;

  @IsOptional()
  @IsString()
  currentSituation?: string;

  @IsOptional()
  @IsString()
  targetResult?: string;

  @IsOptional()
  @IsString()
  clientThoughts?: string;
}

export class CreateClientDocumentDto implements ClientDocumentCreateRequest {
  @IsString()
  @IsNotEmpty()
  fileName!: string;

  @IsInt()
  @Min(0)
  @Max(25 * 1024 * 1024)
  @Type(() => Number)
  fileSize!: number;

  @IsString()
  @IsNotEmpty()
  fileUrl!: string;

  @IsString()
  @IsNotEmpty()
  filePath!: string;

  @IsString()
  @IsNotEmpty()
  bucketId!: string;
}

export class OrganizeClientDto {
  @IsOptional()
  @IsString()
  @MaxLength(30000)
  notes?: string;
}

export class ClientKnowledgeDto {
  @IsObject()
  summary!: import("@shared/api.interface").ClientKbSummary;
}
