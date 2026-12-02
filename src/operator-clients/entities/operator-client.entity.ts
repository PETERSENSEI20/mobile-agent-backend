import { Check, Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { Relation } from 'typeorm';

import { moneyColumn } from '../../common/database/money-column';
import { Operator } from '../../operators/entities/operator.entity';
import { User } from '../../users/entities/user.entity';

@Entity('operator_clients')
@Check('CHK_operator_clients_balances', `
  "usd_balance" BETWEEN 0 AND 999999999999.99
  AND "cdf_balance" BETWEEN 0 AND 999999999999.99
`)
export class OperatorClient {
  @PrimaryColumn('uuid', { name: 'user_id', primaryKeyConstraintName: 'PK_operator_clients' })
  userId: string;

  @OneToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_operator_clients_user' })
  user: Relation<User>;

  @Column({ name: 'operator_id', type: 'uuid' })
  operatorId: string;

  @ManyToOne(() => Operator, { onDelete: 'RESTRICT', nullable: false })
  @JoinColumn({ name: 'operator_id', foreignKeyConstraintName: 'FK_operator_clients_operator' })
  operator: Relation<Operator>;

  @Column({ ...moneyColumn, name: 'usd_balance' })
  usdBalance: number;

  @Column({ ...moneyColumn, name: 'cdf_balance' })
  cdfBalance: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
