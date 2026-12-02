import { IsUUID, ValidateIf } from 'class-validator';

export class ListMoneyAdjustmentsDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  operatorId?: string;
}
