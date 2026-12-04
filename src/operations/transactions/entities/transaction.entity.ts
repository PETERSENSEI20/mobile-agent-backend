import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, Unique } from 'typeorm';
import type { Relation } from 'typeorm';

import { moneyColumn } from '../../../common/database/money-column';
import { Operator } from '../../../operators/entities/operator.entity';
import { User } from '../../../users/entities/user.entity';
import { Currency } from '../../money-adjustments/enums/currency.enum';
import { TransactionType } from '../enums/transaction-type.enum';

export interface BalanceChange {
  ownerId: string;
  wallet: 'agentCashBalance' | 'agentElectronicBalance' | 'userBalance' | 'operatorElectronicBalance';
  currency: Currency;
  amountBefore: number;
  amountAfter: number;
}

@Entity('transactions')
@Unique('UQ_transactions_actor_request', ['createdById', 'requestId'])
@Index('IDX_transactions_operator_created', ['operatorId', 'createdAt'])
@Check('CHK_transactions_amounts', `
  "transaction_amount" BETWEEN 0.01 AND 999999999999.99
  AND "fees" BETWEEN 0 AND 999999999999.99
  AND "fee_percentage" BETWEEN 0 AND 100
  AND ("cash_amount" IS NULL OR "cash_amount" BETWEEN 0.01 AND 999999999999.99)
  AND "sending_person_id" <> "receiving_person_id"
`)
@Check('CHK_transactions_fees', `
  "fee_allocation_version" IN (1, 2)
  AND "fees" = round("transaction_amount" * "fee_percentage" / 100, 2)
  AND CASE "transaction_type"
    WHEN 'clientDeposit' THEN "fees" = 0 AND "fee_percentage" = 0
      AND "fee_recipient_type" IS NULL AND "fee_recipient_id" IS NULL
      AND "cash_currency" IS NOT NULL AND "cash_amount" IS NOT NULL
    WHEN 'clientWithdraw' THEN (
      ("fee_allocation_version" = 1 AND "fee_recipient_type" IS NOT DISTINCT FROM 'agent'
        AND "fee_recipient_id" IS NOT DISTINCT FROM "receiving_person_id")
      OR ("fee_allocation_version" = 2 AND "fee_recipient_type" IS NOT DISTINCT FROM 'operator'
        AND "fee_recipient_id" IS NOT DISTINCT FROM "operator_id")
      )
      AND "cash_currency" IS NOT NULL AND "cash_amount" IS NOT NULL
    ELSE "fee_recipient_type" IS NOT DISTINCT FROM 'operator'
      AND "fee_recipient_id" IS NOT DISTINCT FROM "operator_id"
      AND "cash_currency" IS NULL AND "cash_amount" IS NULL
  END
`)
export class Transaction {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'PK_transactions' })
  id: string;

  @Column({ name: 'request_id', type: 'uuid' })
  requestId: string;

  @Column({ name: 'operator_id', type: 'uuid' })
  operatorId: string;

  @ManyToOne(() => Operator, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'operator_id', foreignKeyConstraintName: 'FK_transactions_operator' })
  operator: Relation<Operator>;

  @Column({ name: 'sending_person_id', type: 'uuid' })
  sendingPersonId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'sending_person_id', foreignKeyConstraintName: 'FK_transactions_sender' })
  sendingPerson: Relation<User>;

  @Column({ name: 'receiving_person_id', type: 'uuid' })
  receivingPersonId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'receiving_person_id', foreignKeyConstraintName: 'FK_transactions_recipient' })
  receivingPerson: Relation<User>;

  @Column({ name: 'created_by_id', type: 'uuid' })
  createdById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'created_by_id', foreignKeyConstraintName: 'FK_transactions_actor' })
  createdBy: Relation<User>;

  @Column({ name: 'transaction_type', type: 'enum', enum: TransactionType, enumName: 'transaction_type' })
  transactionType: TransactionType;

  @Column({ ...moneyColumn, default: undefined, name: 'transaction_amount' })
  transactionAmount: number;

  @Column({ name: 'transaction_currency', type: 'enum', enum: Currency, enumName: 'adjustment_currency' })
  transactionCurrency: Currency;

  @Column({ name: 'cash_currency', type: 'enum', enum: Currency, enumName: 'adjustment_currency', nullable: true })
  cashCurrency: Currency | null;

  @Column({ ...moneyColumn, default: undefined, name: 'cash_amount', nullable: true,
    transformer: { to: (value: number | null) => value, from: (value: string | null) => value === null ? null : Number(value) } })
  cashAmount: number | null;

  @Column({ name: 'exchange_rate', type: 'numeric', precision: 15, scale: 8, nullable: true,
    transformer: { to: (value: number | null) => value, from: (value: string | null) => value === null ? null : Number(value) } })
  exchangeRate: number | null;

  @Column({ ...moneyColumn, name: 'fees' })
  fees: number;

  @Column({ name: 'fee_percentage', type: 'numeric', precision: 7, scale: 4,
    transformer: { to: (value: number) => value, from: (value: string) => Number(value) } })
  feePercentage: number;

  @Column({ name: 'fee_recipient_type', type: 'varchar', length: 8, nullable: true })
  feeRecipientType: 'agent' | 'operator' | null;

  @Column({ name: 'fee_recipient_id', type: 'uuid', nullable: true })
  feeRecipientId: string | null;

  @Column({ name: 'fee_allocation_version', type: 'smallint', default: 2 })
  feeAllocationVersion: number;

  @Column({ name: 'fee_reallocated_at', type: 'timestamptz', nullable: true })
  feeReallocatedAt: Date | null;

  @Column({ name: 'balance_changes', type: 'jsonb' })
  balanceChanges: BalanceChange[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
