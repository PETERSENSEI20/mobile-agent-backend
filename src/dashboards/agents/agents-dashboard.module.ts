import { Module } from '@nestjs/common';

import { DashboardsCoreModule } from '../dashboards-core.module';
import { AgentsDashboardController } from './agents-dashboard.controller';

@Module({
  imports: [DashboardsCoreModule],
  controllers: [AgentsDashboardController],
})
export class AgentsDashboardModule {}
