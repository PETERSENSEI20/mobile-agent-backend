import { Module } from '@nestjs/common';

import { DashboardsCoreModule } from '../dashboards-core.module';
import { SuperAdminDashboardController } from './super-admin-dashboard.controller';

@Module({
  imports: [DashboardsCoreModule],
  controllers: [SuperAdminDashboardController],
})
export class SuperAdminDashboardModule {}
