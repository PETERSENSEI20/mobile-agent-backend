import { IsEnum, IsNumber, IsPositive, IsUUID, Max, ValidateIf } from 'class-validator';

import { MONEY_LIMIT } from '../../../common/utils/money';
import { AdjustmentTarget } from '../enums/adjustment-target.enum';
import { AdjustmentType } from '../enums/adjustment-type.enum';
import { Currency } from '../enums/currency.enum';

export class CreateMoneyAdjustmentDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  operatorId?: string;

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
