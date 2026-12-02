export const moneyColumn = {
  type: 'numeric' as const,
  precision: 14,
  scale: 2,
  default: 0,
  transformer: {
    to: (value: number) => value,
    from: (value: string) => Number(value),
  },
};
