import { Module } from '@nestjs/common';

import { DashboardsCoreModule } from '../dashboards-core.module';
import { OperatorAdminDashboardController } from './operator-admin-dashboard.controller';

@Module({
  imports: [DashboardsCoreModule],
  controllers: [OperatorAdminDashboardController],
})
export class OperatorAdminDashboardModule {}
