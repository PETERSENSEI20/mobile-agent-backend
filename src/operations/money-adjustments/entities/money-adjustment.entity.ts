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
export class MoneyAdjustment {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'PK_money_adjustments' })
  id: string;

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
