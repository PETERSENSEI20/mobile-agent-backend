import { Type } from 'class-transformer';
import { IsDateString, IsInt, Max, Min, ValidateIf } from 'class-validator';

export class PageQueryDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsDateString()
  from?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsDateString()
  to?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset = 0;
}
