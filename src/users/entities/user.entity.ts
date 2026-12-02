import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, Unique, UpdateDateColumn } from 'typeorm';
import type { Relation } from 'typeorm';
import { Operator } from '../../operators/entities/operator.entity';
import { UserRole } from '../enums/user-role.enum';

@Entity('users')
@Index('IDX_users_creator', ['createdById'])
@Unique('UQ_users_email', ['email'])
@Unique('UQ_users_country_phone', ['countryNumberPrefix', 'phoneNumber'])
@Check('CHK_users_operator_required', `"role" = 'superAdmin' OR "operator_id" IS NOT NULL`)
@Check('CHK_users_phone_format', `"phone_number" ~ '^[0-9]{9}$' AND "country_number_prefix" ~ '^[+][1-9][0-9]{0,2}$'`)
export class User {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'PK_users' })
  id: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ name: 'created_by_id', type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_id', foreignKeyConstraintName: 'FK_users_creator' })
  createdBy: Relation<User> | null;

  @Column({ type: 'varchar', length: 254, nullable: true })
  email: string | null;

  @Column({ name: 'phone_number', type: 'varchar', length: 9 })
  phoneNumber: string;

  @Column({ name: 'country_number_prefix', type: 'varchar', length: 4, default: '+243' })
  countryNumberPrefix: string;

  @Column({ type: 'varchar', length: 255, select: false })
  password: string;

  @Column({ type: 'enum', enum: UserRole, enumName: 'user_role', default: UserRole.User })
  role: UserRole;

  @Column({ name: 'operator_id', type: 'uuid', nullable: true })
  operatorId: string | null;

  @ManyToOne(() => Operator, (operator) => operator.users, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'operator_id', foreignKeyConstraintName: 'FK_users_operator' })
  operator: Relation<Operator> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
