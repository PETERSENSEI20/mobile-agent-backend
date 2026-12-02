import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsNotEmpty, IsString, IsUUID, Matches, MaxLength, ValidateIf } from 'class-validator';

import { COUNTRY_NUMBER_PREFIX_PATTERN, USER_PASSWORD_PATTERN } from '../../common/constants/credentials';
import { UserRole } from '../enums/user-role.enum';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class UpdateUserDto {
  @ValidateIf((_, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(15)
  phoneNumber?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @Matches(COUNTRY_NUMBER_PREFIX_PATTERN)
  countryNumberPrefix?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(USER_PASSWORD_PATTERN, { message: 'password must contain exactly 6 digits' })
  password?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(UserRole)
  role?: UserRole;

  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsUUID()
  operatorId?: string | null;
}
