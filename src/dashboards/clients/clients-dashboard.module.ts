import { Module } from '@nestjs/common';

import { DashboardsCoreModule } from '../dashboards-core.module';
import { ClientsDashboardController } from './clients-dashboard.controller';

@Module({
  imports: [DashboardsCoreModule],
  controllers: [ClientsDashboardController],
})
export class ClientsDashboardModule {}
