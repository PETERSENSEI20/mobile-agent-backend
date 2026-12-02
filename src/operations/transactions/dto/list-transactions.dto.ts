import { PageQueryDto } from '../../../common/dto/page-query.dto';
import { Currency } from '../../money-adjustments/enums/currency.enum';
import { IsEnum, IsUUID, ValidateIf } from 'class-validator';

import { TransactionType } from '../enums/transaction-type.enum';

export class ListTransactionsDto extends PageQueryDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  operatorId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(TransactionType)
  transactionType?: TransactionType;

  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  sendingPersonId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  receivingPersonId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(Currency)
  currency?: Currency;
}
