import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

import { COUNTRY_NUMBER_PREFIX_PATTERN, DEFAULT_COUNTRY_NUMBER_PREFIX, USER_PASSWORD_PATTERN } from '../../common/constants/credentials';

export class LoginDto {
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  identifier: string;

  @IsString()
  @Matches(COUNTRY_NUMBER_PREFIX_PATTERN)
  countryNumberPrefix = DEFAULT_COUNTRY_NUMBER_PREFIX;

  @IsString()
  @IsNotEmpty()
  @Matches(USER_PASSWORD_PATTERN, { message: 'password must contain exactly 6 digits' })
  password: string;
}
