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
