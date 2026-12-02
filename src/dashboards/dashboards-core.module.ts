import { Module } from '@nestjs/common';

import { AuthJwtModule } from '../auth/auth-jwt.module';
import { UsersModule } from '../users/users.module';
import { DashboardsService } from './dashboards.service';

@Module({
  imports: [AuthJwtModule, UsersModule],
  providers: [DashboardsService],
  exports: [DashboardsService, AuthJwtModule, UsersModule],
})
export class DashboardsCoreModule {}
