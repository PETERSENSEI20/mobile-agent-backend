import { RouteFeesToOperator1796774400000 } from './migrations/1796774400000-route-fees-to-operator';
import { DataSourceOptions } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { CreateUsers1796169600000 } from './migrations/1796169600000-create-users';
import { Operator } from '../operators/entities/operator.entity';
import { CreateOperators1796256000000 } from './migrations/1796256000000-create-operators';
import { CreateMoneyAdjustments1796342400000 } from './migrations/1796342400000-create-money-adjustments';
import { MoneyAdjustment } from '../operations/money-adjustments/entities/money-adjustment.entity';
import { Agent } from '../agents/entities/agent.entity';
import { OperatorClient } from '../operator-clients/entities/operator-client.entity';
import { OperatorSetting } from '../operator-settings/entities/operator-setting.entity';
import { Transaction } from '../operations/transactions/entities/transaction.entity';
import { AddWalletsAndTransactions1796428800000 } from './migrations/1796428800000-add-wallets-and-transactions';
import { RemoveTransactionFingerprint1796515200000 } from './migrations/1796515200000-remove-transaction-fingerprint';
import { UpdateUserProvisioning1796601600000 } from './migrations/1796601600000-update-user-provisioning';
import { AddAdjustmentReasonsAndUserCreators1796688000000 } from './migrations/1796688000000-add-adjustment-reasons-and-user-creators';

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
    entities: [User, Operator, MoneyAdjustment, Agent, OperatorClient, OperatorSetting, Transaction],
    migrations: [
      CreateUsers1796169600000,
      CreateOperators1796256000000,
      CreateMoneyAdjustments1796342400000,
      AddWalletsAndTransactions1796428800000,
      RemoveTransactionFingerprint1796515200000,
      UpdateUserProvisioning1796601600000,
      AddAdjustmentReasonsAndUserCreators1796688000000,
      RouteFeesToOperator1796774400000,
    ],
    synchronize: false,
    migrationsRun: false,
  };
}
