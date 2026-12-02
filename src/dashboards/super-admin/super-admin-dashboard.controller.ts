import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../../auth/jwt-auth.guard';
import { UserRole } from '../../users/enums/user-role.enum';
import { DashboardsService } from '../dashboards.service';
import { DashboardQueryDto } from '../dto/dashboard-query.dto';

@Controller('dashboards/super-admin')
@UseGuards(JwtAuthGuard)
export class SuperAdminDashboardController {
  constructor(private readonly dashboards: DashboardsService) {}

  @Get()
  get(@Req() request: AuthenticatedRequest, @Query() filters: DashboardQueryDto) {
    return this.dashboards.get(UserRole.SuperAdmin, request.user, filters);
  }
}

