import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthJwtModule } from '../auth/auth-jwt.module';
import { UsersModule } from '../users/users.module';
import { OperatorSetting } from './entities/operator-setting.entity';
import { OperatorSettingsController } from './operator-settings.controller';
import { OperatorSettingsService } from './operator-settings.service';

@Module({
  imports: [TypeOrmModule.forFeature([OperatorSetting]), UsersModule, AuthJwtModule],
  controllers: [OperatorSettingsController],
  providers: [OperatorSettingsService],
})
export class OperatorSettingsModule {}
