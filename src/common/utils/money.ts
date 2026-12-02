export const MONEY_LIMIT = 999999999999.99;

// Round decimal inputs before converting them to integer cents for arithmetic.
const moneyFormat = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function roundMoney(value: number): number {
  return Number(moneyFormat.format(value));
}

export function toCents(value: number): bigint {
  return BigInt(moneyFormat.format(value).replace('.', ''));
}

export function fromCents(value: bigint): number {
  return Number(value) / 100;
}
import { BadRequestException } from '@nestjs/common';


export function changeAmount(current: number, delta: bigint): number {
  const result = toCents(current) + delta;

  if (result < 0n) {
    throw new BadRequestException('Insufficient funds');
  }

  if (result > toCents(MONEY_LIMIT)) {
    throw new BadRequestException('Balance would exceed the supported amount');
  }

  return fromCents(result);
}

function divideRounded(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator;
}

export function percentageFee(amount: bigint, percentage: number): bigint {
  const units = BigInt(percentage.toFixed(4).replace('.', ''));

  return divideRounded(amount * units, 1000000n);
}

export function convertCash(amount: bigint, rate: number, usdToCdf: boolean): bigint {
  const units = BigInt(rate.toFixed(8).replace('.', ''));

  return usdToCdf
    ? divideRounded(amount * units, 100000000n)
    : divideRounded(amount * 100000000n, units);
}
