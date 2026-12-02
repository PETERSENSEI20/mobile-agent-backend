import { Check, Column, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { Relation } from 'typeorm';

import { Currency } from '../../operations/money-adjustments/enums/currency.enum';
import { Operator } from '../../operators/entities/operator.entity';

const decimal = {
  type: 'numeric' as const,
  transformer: {
    to: (value: number | null) => value,
    from: (value: string | null) => value === null ? null : Number(value),
  },
};

@Entity('operator_settings')
@Check('CHK_operator_settings_values', `
  cardinality("allowed_currencies") > 0
  AND array_position("allowed_currencies", NULL) IS NULL
  AND ("exchange_rate" IS NULL OR "exchange_rate" BETWEEN 0.00000001 AND 1000000)
  AND "client_withdraw_fee" BETWEEN 0 AND 100
  AND "client_transfer_fee" BETWEEN 0 AND 100
`)
export class OperatorSetting {
  @PrimaryColumn('uuid', { name: 'operator_id', primaryKeyConstraintName: 'PK_operator_settings' })
  operatorId: string;

  @OneToOne(() => Operator, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'operator_id', foreignKeyConstraintName: 'FK_operator_settings_operator' })
  operator: Relation<Operator>;

  @Column({
    name: 'allowed_currencies',
    type: 'enum',
    enum: Currency,
    enumName: 'adjustment_currency',
    array: true,
    default: () => `ARRAY['USD','CDF']::adjustment_currency[]`,
  })
  allowedCurrencies: Currency[];

  @Column({ ...decimal, name: 'exchange_rate', precision: 15, scale: 8, nullable: true })
  exchangeRate: number | null;

  @Column({ ...decimal, name: 'client_withdraw_fee', precision: 7, scale: 4, default: 0 })
  clientWithdrawFee: number;

  @Column({ ...decimal, name: 'client_transfer_fee', precision: 7, scale: 4, default: 0 })
  clientToClientTransactionFee: number;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
