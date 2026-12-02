import { IsEnum, ValidateIf } from 'class-validator';
import { UserRole } from '../enums/user-role.enum';

export class ListUsersDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(UserRole)
  role?: UserRole;
}
