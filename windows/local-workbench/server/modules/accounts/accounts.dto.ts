import { Transform, Type } from 'class-transformer';
import {
  IsString,
  IsInt,
  IsOptional,
  IsIn,
  IsUUID,
  Min,
  Max,
  IsNotEmpty,
  IsArray,
  ArrayMinSize,
  ArrayMaxSize,
  ArrayUnique,
  ValidateIf,
  ValidateNested,
  IsObject,
} from 'class-validator';
import { PLATFORMS, MONETIZATION_TYPES } from '@shared/api.interface';
import { EmptyToUndefined } from '@server/common/decorators/empty-to-undefined';
import type {
  AccountCreateRequest,
  AccountUpdateRequest,
  AccountOperationStrategy,
  AccountPublishRule,
  Platform,
  MonetizationType,
  AccountDocumentCreateRequest,
} from '@shared/api.interface';

export class AccountOperationStrategyDto implements AccountOperationStrategy {
  @IsOptional()
  @IsString()
  publishFrequency?: string;

  @IsOptional()
  @IsString()
  publishTimeSlots?: string;

  @IsOptional()
  @IsString()
  pillarMix?: string;

  @IsOptional()
  @IsString()
  formatMix?: string;

  @IsOptional()
  @IsString()
  validationFocus?: string;

  @IsOptional()
  @IsString()
  phaseFocus?: string;

  @IsOptional()
  @IsString()
  goalPeriod?: string;

  @IsOptional()
  @IsString()
  publishRhythmNote?: string;
}

export class AccountQueryDto {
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
  @Type(() => String)
  @IsString()
  @IsIn(PLATFORMS)
  platform?: Platform;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @Type(() => String)
  @IsString()
  @IsIn(MONETIZATION_TYPES)
  monetizationType?: MonetizationType;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsUUID()
  clientId?: string;

  @IsOptional()
  @Transform(({ obj, key, value }) =>
    obj[key] === '' ? undefined : value,
  )
  @IsString()
  keyword?: string;
}

export class CreateAccountDto implements AccountCreateRequest {
  @IsString()
  @IsNotEmpty()
  accountName!: string;

  @Type(() => String)
  @IsString()
  @IsIn(MONETIZATION_TYPES)
  monetizationType!: MonetizationType;

  @ValidateIf(o => o.platforms === undefined || o.platform !== undefined)
  @Type(() => String)
  @IsString()
  @IsIn(PLATFORMS)
  platform?: Platform;

  @ValidateIf(o => o.platforms !== undefined)
  @Type(() => String)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PLATFORMS.length)
  @ArrayUnique()
  @IsIn(PLATFORMS, { each: true })
  platforms?: Platform[];

  @IsOptional()
  @IsString()
  accountPositioning?: string;

  @IsOptional()
  @IsString()
  contentCategory?: string;

  @IsOptional()
  @IsString()
  contentTypeFocus?: string;

  @IsOptional()
  @IsString()
  targetAudience?: string;

  @IsOptional()
  @IsString()
  recentPromotionGoals?: string;

  @IsOptional()
  @IsString()
  targetResult?: string;

  @IsOptional()
  @IsString()
  clientThoughts?: string;

  @IsOptional()
  @IsString()
  complianceTaboos?: string;

  @IsOptional()
  @IsString()
  remark?: string;

  @Type(() => Number)
  @IsInt()
  currentFollowers!: number;

  @IsOptional()
  @IsString()
  updateFrequency?: string;

  @IsOptional()
  @IsString()
  personaStyle?: string;

  @IsOptional()
  @IsString()
  historicalHits?: string;

  @IsOptional()
  @IsString()
  competitorAccounts?: string;

  @IsOptional()
  @IsString()
  aiTopicSuggestions?: string;

  @IsOptional()
  @IsString()
  differentiation?: string;

  @IsOptional()
  @IsString()
  conversionGuide?: string;

  @IsOptional()
  @IsString()
  appearanceBoundary?: string;

  @IsOptional()
  @IsString()
  competitionTrend?: string;

  @IsOptional()
  @IsString()
  platformStrategy?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  personaIds?: string[];

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  primaryPersonaId?: string | null;

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  clientId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => AccountOperationStrategyDto)
  operationStrategy?: AccountOperationStrategyDto;

  @IsOptional()
  @IsObject()
  publishRule?: AccountPublishRule;
}

export class UpdateAccountDto implements AccountUpdateRequest {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  accountName?: string;

  @IsOptional()
  @Type(() => String)
  @IsString()
  @IsIn(MONETIZATION_TYPES)
  monetizationType?: MonetizationType;

  @ValidateIf(o => o.platform !== undefined)
  @Type(() => String)
  @IsString()
  @IsIn(PLATFORMS)
  platform?: Platform;

  @ValidateIf(o => o.platforms !== undefined)
  @Type(() => String)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PLATFORMS.length)
  @ArrayUnique()
  @IsIn(PLATFORMS, { each: true })
  platforms?: Platform[];

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  accountPositioning?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  contentCategory?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  contentTypeFocus?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  targetAudience?: string;

  @IsOptional()
  @IsString()
  recentPromotionGoals?: string;

  @IsOptional()
  @IsString()
  targetResult?: string;

  @IsOptional()
  @IsString()
  clientThoughts?: string;

  @IsOptional()
  @IsString()
  complianceTaboos?: string;

  @IsOptional()
  @IsString()
  remark?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @EmptyToUndefined()
  currentFollowers?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  updateFrequency?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  personaStyle?: string;

  @IsOptional()
  @IsString()
  historicalHits?: string;

  @IsOptional()
  @IsString()
  competitorAccounts?: string;

  @IsOptional()
  @IsString()
  aiTopicSuggestions?: string;

  @IsOptional()
  @IsString()
  differentiation?: string;

  @IsOptional()
  @IsString()
  conversionGuide?: string;

  @IsOptional()
  @IsString()
  appearanceBoundary?: string;

  @IsOptional()
  @IsString()
  competitionTrend?: string;

  @IsOptional()
  @IsString()
  platformStrategy?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  personaIds?: string[];

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  primaryPersonaId?: string | null;

  @IsOptional()
  @IsUUID()
  @EmptyToUndefined()
  clientId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => AccountOperationStrategyDto)
  operationStrategy?: AccountOperationStrategyDto;

  @IsOptional()
  @IsObject()
  publishRule?: AccountPublishRule;
}

export class CreateAccountDocumentDto implements AccountDocumentCreateRequest {
  @IsString()
  @IsNotEmpty()
  fileName!: string;

  @IsString()
  @IsNotEmpty()
  fileType!: string;

  @IsInt()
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

export class AccountDocumentQueryDto {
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
  pageSize?: number = 20;
}
