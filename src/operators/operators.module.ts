import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { UsersModule } from '../users/users.module';
import { AuthJwtModule } from '../auth/auth-jwt.module';
import { Operator } from './entities/operator.entity';
import { OperatorsController } from './operators.controller';
import { OperatorsService } from './operators.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Operator]),
    UsersModule,
    AuthJwtModule,
  ],
  controllers: [OperatorsController],
  providers: [OperatorsService],
})
export class OperatorsModule {}
