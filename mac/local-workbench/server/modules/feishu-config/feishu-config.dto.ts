import { IsString, IsNotEmpty } from 'class-validator';

export class FeishuConfigUpdateDto {
  @IsString()
  @IsNotEmpty()
  appId!: string;

  @IsString()
  appSecret!: string;

  @IsString()
  @IsNotEmpty()
  baseToken!: string;
}
