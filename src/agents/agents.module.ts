import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthJwtModule } from '../auth/auth-jwt.module';
import { UsersModule } from '../users/users.module';
import { Agent } from './entities/agent.entity';
import { AgentsController } from './agents.controller';
import { AgentsService } from './agents.service';

@Module({
  imports: [TypeOrmModule.forFeature([Agent]), UsersModule, AuthJwtModule],
  controllers: [AgentsController],
  providers: [AgentsService],
})
export class AgentsModule {}
