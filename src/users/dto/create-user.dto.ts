import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsNotEmpty, IsString, IsUUID, Matches, MaxLength, ValidateIf } from 'class-validator';

import { COUNTRY_NUMBER_PREFIX_PATTERN, DEFAULT_COUNTRY_NUMBER_PREFIX } from '../../common/constants/credentials';
import { UserRole } from '../enums/user-role.enum';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class CreateUserDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @Transform(({ value }: { value: unknown }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @ValidateIf((_, value) => value !== undefined && value !== null)
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(15)
  phoneNumber: string;

  @Transform(trim)
  @IsString()
  @Matches(COUNTRY_NUMBER_PREFIX_PATTERN)
  countryNumberPrefix?: string = DEFAULT_COUNTRY_NUMBER_PREFIX;

  @IsEnum(UserRole)
  role: UserRole;

  @ValidateIf((dto: CreateUserDto, value) => dto.role !== UserRole.SuperAdmin || (value !== undefined && value !== null))
  @IsUUID()
  operatorId?: string | null;
}
