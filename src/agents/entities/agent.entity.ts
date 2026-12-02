import { Check, Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { Relation } from 'typeorm';

import { moneyColumn } from '../../common/database/money-column';
import { Operator } from '../../operators/entities/operator.entity';
import { User } from '../../users/entities/user.entity';

@Entity('agents')
@Check('CHK_agents_balances', `
  "cash_usd" BETWEEN 0 AND 999999999999.99
  AND "cash_cdf" BETWEEN 0 AND 999999999999.99
  AND "electronic_usd" BETWEEN 0 AND 999999999999.99
  AND "electronic_cdf" BETWEEN 0 AND 999999999999.99
`)
export class Agent {
  @PrimaryColumn('uuid', { name: 'user_id', primaryKeyConstraintName: 'PK_agents' })
  userId: string;

  @OneToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_agents_user' })
  user: Relation<User>;

  @Column({ name: 'operator_id', type: 'uuid' })
  operatorId: string;

  @ManyToOne(() => Operator, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'operator_id', foreignKeyConstraintName: 'FK_agents_operator' })
  operator: Relation<Operator>;

  @Column({ ...moneyColumn, name: 'cash_usd' })
  cashUsd: number;

  @Column({ ...moneyColumn, name: 'cash_cdf' })
  cashCdf: number;

  @Column({ ...moneyColumn, name: 'electronic_usd' })
  electronicUsd: number;

  @Column({ ...moneyColumn, name: 'electronic_cdf' })
  electronicCdf: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
