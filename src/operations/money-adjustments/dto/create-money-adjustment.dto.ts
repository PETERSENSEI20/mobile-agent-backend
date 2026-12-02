import { IsEnum, IsNotEmpty, IsNumber, IsPositive, IsString, IsUUID, Max, MaxLength, ValidateIf } from 'class-validator';
import { Transform } from 'class-transformer';

import { MONEY_LIMIT } from '../../../common/utils/money';
import { AdjustmentTarget } from '../enums/adjustment-target.enum';
import { AdjustmentType } from '../enums/adjustment-type.enum';
import { Currency } from '../enums/currency.enum';

export class CreateMoneyAdjustmentDto {
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  operatorId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  agentId?: string;

  @IsEnum(AdjustmentTarget)
  target: AdjustmentTarget;

  @IsEnum(AdjustmentType)
  adjustmentType: AdjustmentType;

  @IsNumber()
  @IsPositive()
  @Max(MONEY_LIMIT)
  adjustmentAmount: number;

  @IsEnum(Currency)
  currency: Currency;
}
