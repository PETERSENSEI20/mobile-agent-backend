import { IsEnum, IsString, Matches, MaxLength } from 'class-validator';
import { COUNTRY_NUMBER_PREFIX_PATTERN, DEFAULT_COUNTRY_NUMBER_PREFIX } from '../../../common/constants/credentials';
import { TransactionType } from '../enums/transaction-type.enum';

export class LookupRecipientDto {
  @IsString()
  @MaxLength(20)
  @Matches(/^\+?[0-9 ()-]{9,20}$/)
  phoneNumber: string;

  @IsString()
  @Matches(COUNTRY_NUMBER_PREFIX_PATTERN)
  countryNumberPrefix = DEFAULT_COUNTRY_NUMBER_PREFIX;

  @IsEnum(TransactionType)
  transactionType: TransactionType;
}
