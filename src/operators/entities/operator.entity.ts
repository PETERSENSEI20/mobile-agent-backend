import {
  Column,
  Check,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

import { User } from '../../users/entities/user.entity';
import { Transaction } from '../../operations/transactions/entities/transaction.entity';
import type { Relation } from 'typeorm';

const money = {
  type: 'numeric' as const,
  precision: 14,
  scale: 2,
  default: 0,
  transformer: {
    to: (value: number) => value,
    from: (value: string | null) => value === null ? null : Number(value),
  },
};

@Entity('operators')
@Check('CHK_operators_money_range', `
  "real_initial_cash_usd" BETWEEN 0 AND 999999999999.99
  AND "real_initial_cash_cdf" BETWEEN 0 AND 999999999999.99
  AND "real_actual_cash_usd" BETWEEN 0 AND 999999999999.99
  AND "real_actual_cash_cdf" BETWEEN 0 AND 999999999999.99
  AND "electronic_initial_balance_usd" BETWEEN 0 AND 999999999999.99
  AND "electronic_initial_balance_cdf" BETWEEN 0 AND 999999999999.99
  AND "electronic_actual_balance_usd" BETWEEN 0 AND 999999999999.99
  AND "electronic_actual_balance_cdf" BETWEEN 0 AND 999999999999.99
`)
@Check('CHK_operators_initial_cash_pair', `
  ("real_initial_cash_usd" IS NULL) = ("real_initial_cash_cdf" IS NULL)
`)
@Check('CHK_operators_initial_balance_pair', `
  ("electronic_initial_balance_usd" IS NULL) = ("electronic_initial_balance_cdf" IS NULL)
`)
@Check('CHK_operators_uninitialized_actual', `
  ("real_initial_cash_usd" IS NOT NULL OR ("real_actual_cash_usd" = 0 AND "real_actual_cash_cdf" = 0))
  AND ("electronic_initial_balance_usd" IS NOT NULL OR ("electronic_actual_balance_usd" = 0 AND "electronic_actual_balance_cdf" = 0))
`)
export class Operator {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'PK_operators' })
  id: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 100 })
  country: string;

  @Column({ name: 'specific_numbers', type: 'text', array: true })
  specificNumbers: string[];

  @Column({ ...money, default: undefined, nullable: true, name: 'real_initial_cash_usd' })
  realInitialCashInUsd: number | null;

  @Column({ ...money, default: undefined, nullable: true, name: 'real_initial_cash_cdf' })
  realInitialCashInCdf: number | null;

  @Column({ ...money, name: 'real_actual_cash_usd' })
  realActualCashInUsd: number;

  @Column({ ...money, name: 'real_actual_cash_cdf' })
  realActualCashInCdf: number;

  @Column({ ...money, default: undefined, nullable: true, name: 'electronic_initial_balance_usd' })
  electronicInitialBalanceInUsd: number | null;

  @Column({ ...money, default: undefined, nullable: true, name: 'electronic_initial_balance_cdf' })
  electronicInitialBalanceInCdf: number | null;

  @Column({ ...money, name: 'electronic_actual_balance_usd' })
  electronicActualBalanceInUsd: number;

  @Column({ ...money, name: 'electronic_actual_balance_cdf' })
  electronicActualBalanceInCdf: number;

  @OneToMany(() => User, (user) => user.operator)
  users: User[];

  @OneToMany(() => Transaction, (transaction) => transaction.operator)
  transactions: Relation<Transaction[]>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
