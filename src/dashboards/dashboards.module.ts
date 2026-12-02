import { Module } from '@nestjs/common';

import { SuperAdminDashboardModule } from './super-admin/super-admin-dashboard.module';
import { OperatorAdminDashboardModule } from './operator-admin/operator-admin-dashboard.module';
import { AgentsDashboardModule } from './agents/agents-dashboard.module';
import { ClientsDashboardModule } from './clients/clients-dashboard.module';

@Module({
  imports: [SuperAdminDashboardModule, OperatorAdminDashboardModule, AgentsDashboardModule, ClientsDashboardModule],
})
export class DashboardsModule {}
