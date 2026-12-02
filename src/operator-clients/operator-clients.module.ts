import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthJwtModule } from '../auth/auth-jwt.module';
import { UsersModule } from '../users/users.module';
import { OperatorClient } from './entities/operator-client.entity';
import { OperatorClientsController } from './operator-clients.controller';
import { OperatorClientsService } from './operator-clients.service';

@Module({
  imports: [TypeOrmModule.forFeature([OperatorClient]), UsersModule, AuthJwtModule],
  controllers: [OperatorClientsController],
  providers: [OperatorClientsService],
})
export class OperatorClientsModule {}
