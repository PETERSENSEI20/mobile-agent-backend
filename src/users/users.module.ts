import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AuthJwtModule } from '../auth/auth-jwt.module';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { Operator } from '../operators/entities/operator.entity';

@Module({
  imports: [TypeOrmModule.forFeature([User, Operator]), AuthJwtModule],
  controllers: [UsersController],
  providers: [UsersService, JwtAuthGuard, OptionalJwtAuthGuard],
  exports: [UsersService, JwtAuthGuard],
})
export class UsersModule {}
