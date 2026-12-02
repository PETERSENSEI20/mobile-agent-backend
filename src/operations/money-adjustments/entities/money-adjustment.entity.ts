import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';

import { Operator } from '../../../operators/entities/operator.entity';
import { User } from '../../../users/entities/user.entity';
import { AdjustmentTarget } from '../enums/adjustment-target.enum';
import { AdjustmentType } from '../enums/adjustment-type.enum';
import { Currency } from '../enums/currency.enum';
import { Agent } from '../../../agents/entities/agent.entity';

const money = {
  type: 'numeric' as const,
  precision: 14,
  scale: 2,
  transformer: {
    to: (value: number) => value,
    from: (value: string) => Number(value),
  },
};

@Entity('money_adjustments')
@Index('IDX_money_adjustments_operator_created', ['operatorId', 'createdAt'])
@Check('CHK_money_adjustments_amounts', `
  "adjustment_amount" BETWEEN 0.01 AND 999999999999.99
  AND "amount_before_adjustment" BETWEEN 0 AND 999999999999.99
  AND "amount_after_adjustment" BETWEEN 0 AND 999999999999.99
`)
@Check('CHK_money_adjustments_arithmetic', `
  "amount_after_adjustment" = "amount_before_adjustment" +
  CASE WHEN "adjustment_type" = 'positive' THEN "adjustment_amount" ELSE -"adjustment_amount" END
`)
@Check('CHK_money_adjustments_agent_transfer', `
  CASE WHEN "target" IN ('agentCashBalance', 'agentElectronicBalance') THEN
    "agent_id" IS NOT NULL
    AND "reserve_before_adjustment" IS NOT NULL
    AND "reserve_after_adjustment" IS NOT NULL
    AND "reserve_before_adjustment" BETWEEN 0 AND 999999999999.99
    AND "reserve_after_adjustment" BETWEEN 0 AND 999999999999.99
    AND "reserve_after_adjustment" - "reserve_before_adjustment"
      = "amount_before_adjustment" - "amount_after_adjustment"
  ELSE
    "agent_id" IS NULL AND "reserve_before_adjustment" IS NULL AND "reserve_after_adjustment" IS NULL
  END
`)
export class MoneyAdjustment {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'PK_money_adjustments' })
  id: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  reason: string | null;

  @Column({ name: 'operator_id', type: 'uuid' })
  operatorId: string;

  @ManyToOne(() => Operator, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'operator_id', foreignKeyConstraintName: 'FK_money_adjustments_operator' })
  operator: Relation<Operator>;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_money_adjustments_user' })
  user: Relation<User>;

  @Column({ name: 'agent_id', type: 'uuid', nullable: true })
  agentId: string | null;

  @ManyToOne(() => Agent, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'agent_id', foreignKeyConstraintName: 'FK_money_adjustments_agent' })
  agent: Relation<Agent> | null;

  @Column({ ...money, name: 'reserve_before_adjustment', nullable: true,
    transformer: { to: (value: number | null) => value, from: (value: string | null) => value === null ? null : Number(value) } })
  reserveBeforeAdjustment: number | null;

  @Column({ ...money, name: 'reserve_after_adjustment', nullable: true,
    transformer: { to: (value: number | null) => value, from: (value: string | null) => value === null ? null : Number(value) } })
  reserveAfterAdjustment: number | null;

  @Column({ type: 'enum', enum: AdjustmentTarget, enumName: 'adjustment_target' })
  target: AdjustmentTarget;

  @Column({ name: 'adjustment_type', type: 'enum', enum: AdjustmentType, enumName: 'adjustment_type' })
  adjustmentType: AdjustmentType;

  @Column({ ...money, name: 'adjustment_amount' })
  adjustmentAmount: number;

  @Column({ type: 'enum', enum: Currency, enumName: 'adjustment_currency' })
  currency: Currency;

  @Column({ ...money, name: 'amount_before_adjustment' })
  amountBeforeAdjustment: number;

  @Column({ ...money, name: 'amount_after_adjustment' })
  amountAfterAdjustment: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
