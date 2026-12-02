import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsUUID, Max, Min, ValidateIf } from 'class-validator';

import { Currency } from '../../operations/money-adjustments/enums/currency.enum';

export class DashboardQueryDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  operatorId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsDateString()
  from?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsDateString()
  to?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(Currency)
  currency?: Currency;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  recentLimit = 10;
}
