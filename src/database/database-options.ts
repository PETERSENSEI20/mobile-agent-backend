import { DataSourceOptions } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { CreateUsers1796169600000 } from './migrations/1796169600000-create-users';
import { Operator } from '../operators/entities/operator.entity';
import { CreateOperators1796256000000 } from './migrations/1796256000000-create-operators';
import { CreateMoneyAdjustments1796342400000 } from './migrations/1796342400000-create-money-adjustments';
import { MoneyAdjustment } from '../operations/money-adjustments/entities/money-adjustment.entity';

export interface DatabaseEnvironment {
  DB_HOST: string;
  DB_PORT: number;
  DB_USERNAME: string;
  DB_PASSWORD: string;
  DB_DATABASE: string;
  DB_SSL: boolean;
}

export function databaseOptions(env: DatabaseEnvironment): DataSourceOptions {
  return {
    type: 'postgres',
    host: env.DB_HOST,
    port: env.DB_PORT,
    username: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    database: env.DB_DATABASE,
    ssl: env.DB_SSL ? { rejectUnauthorized: true } : false,
    entities: [User, Operator, MoneyAdjustment],
    migrations: [
      CreateUsers1796169600000,
      CreateOperators1796256000000,
      CreateMoneyAdjustments1796342400000,
    ],
    synchronize: false,
    migrationsRun: false,
  };
}
