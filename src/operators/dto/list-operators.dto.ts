import { IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';

import { PageQueryDto } from '../../common/dto/page-query.dto';

export class ListOperatorsDto extends PageQueryDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  operatorId?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(120)
  search?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(100)
  country?: string;
}
