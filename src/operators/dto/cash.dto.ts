import { IsNumber, Max, Min } from 'class-validator';

const limit = 999999999999.99;

export class CashDto {
  @IsNumber()
  @Min(0)
  @Max(limit)
  cashInUsd: number;

  @IsNumber()
  @Min(0)
  @Max(limit)
  cashInCdf: number;
}
