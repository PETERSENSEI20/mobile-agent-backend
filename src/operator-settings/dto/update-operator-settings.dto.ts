import { ArrayNotEmpty, ArrayUnique, IsArray, IsEnum, IsNumber, Max, Min, ValidateIf } from 'class-validator';

import { Currency } from '../../operations/money-adjustments/enums/currency.enum';

export class UpdateOperatorSettingsDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsEnum(Currency, { each: true })
  allowedCurrencies?: Currency[];

  @ValidateIf((_, value) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0.00000001)
  @Max(1000000)
  exchangeRate?: number;

  @ValidateIf((_, value) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  clientWithdrawFee?: number;

  @ValidateIf((_, value) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  clientToClientTransactionFee?: number;
}
