import { IsNumber, Max, Min } from 'class-validator';

const limit = 999999999999.99;

export class BalanceDto {
  @IsNumber()
  @Min(0)
  @Max(limit)
  balanceInUsd: number;

  @IsNumber()
  @Min(0)
  @Max(limit)
  balanceInCdf: number;
}
