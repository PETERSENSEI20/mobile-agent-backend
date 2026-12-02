import { IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';

import { PageQueryDto } from './page-query.dto';

export class ScopedListQueryDto extends PageQueryDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  operatorId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  userId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(120)
  search?: string;
}
