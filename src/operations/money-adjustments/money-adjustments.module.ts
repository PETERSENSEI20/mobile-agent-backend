import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthJwtModule } from '../../auth/auth-jwt.module';
import { UsersModule } from '../../users/users.module';
import { MoneyAdjustment } from './entities/money-adjustment.entity';
import { MoneyAdjustmentsController } from './money-adjustments.controller';
import { MoneyAdjustmentsService } from './money-adjustments.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([MoneyAdjustment]),
    AuthJwtModule,
    UsersModule,
  ],
  controllers: [MoneyAdjustmentsController],
  providers: [MoneyAdjustmentsService],
})
export class MoneyAdjustmentsModule {}
