import { IsEnum, IsNotEmpty, IsNumber, IsPositive, IsString, IsUUID, Matches, Max, ValidateIf } from 'class-validator';

import { USER_PASSWORD_PATTERN } from '../../../common/constants/credentials';

import { MONEY_LIMIT } from '../../../common/utils/money';
import { Currency } from '../../money-adjustments/enums/currency.enum';
import { TransactionType } from '../enums/transaction-type.enum';

export class CreateTransactionDto {
  @IsUUID()
  requestId: string;

  @IsString()
  @IsNotEmpty()
  @Matches(USER_PASSWORD_PATTERN, { message: 'password must contain exactly 6 digits' })
  password: string;

  @IsUUID()
  sendingPersonId: string;

  @IsUUID()
  receivingPersonId: string;

  @IsEnum(TransactionType)
  transactionType: TransactionType;

  @IsNumber()
  @IsPositive()
  @Max(MONEY_LIMIT)
  transactionAmount: number;

  @IsEnum(Currency)
  transactionCurrency: Currency;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(Currency)
  cashCurrency?: Currency;
}
