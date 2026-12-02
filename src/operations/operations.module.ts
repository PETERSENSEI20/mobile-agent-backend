import { Module } from '@nestjs/common';

import { MoneyAdjustmentsModule } from './money-adjustments/money-adjustments.module';
import { TransactionsModule } from './transactions/transactions.module';

@Module({
  imports: [MoneyAdjustmentsModule, TransactionsModule],
})
export class OperationsModule {}
