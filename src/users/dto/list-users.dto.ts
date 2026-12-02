import { IsEnum, ValidateIf } from 'class-validator';
import { UserRole } from '../enums/user-role.enum';
import { ScopedListQueryDto } from '../../common/dto/scoped-list-query.dto';

export class ListUsersDto extends ScopedListQueryDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(UserRole)
  role?: UserRole;
}
