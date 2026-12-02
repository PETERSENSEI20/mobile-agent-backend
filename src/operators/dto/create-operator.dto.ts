import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  IsDefined,
  IsObject,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { BalanceDto } from './balance.dto';
import { CashDto } from './cash.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateOperatorDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  country: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @Matches(/^\d{2}$/, { each: true })
  specificNumbers: string[];

  @ValidateIf((_, value) => value !== undefined)
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CashDto)
  realInitialCash?: CashDto;

  @ValidateIf((_, value) => value !== undefined)
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => BalanceDto)
  electronicInitialBalance?: BalanceDto;
}
