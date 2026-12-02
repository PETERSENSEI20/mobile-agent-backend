import { IsEnum, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';

import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { AdjustmentTarget } from '../enums/adjustment-target.enum';
import { AdjustmentType } from '../enums/adjustment-type.enum';
import { Currency } from '../enums/currency.enum';

export class ListMoneyAdjustmentsDto extends PageQueryDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  operatorId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  agentId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  userId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(AdjustmentTarget)
  target?: AdjustmentTarget;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(AdjustmentType)
  adjustmentType?: AdjustmentType;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(Currency)
  currency?: Currency;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(120)
  search?: string;
}
