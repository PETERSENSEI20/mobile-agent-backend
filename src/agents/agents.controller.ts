import { Controller, Get, Query, Param, ParseUUIDPipe, Req, UseGuards } from '@nestjs/common';

import { ScopedListQueryDto } from '../common/dto/scoped-list-query.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { AgentsService } from './agents.service';

@Controller('agents')
@UseGuards(JwtAuthGuard)
export class AgentsController {
  constructor(private readonly profiles: AgentsService) {}

  @Get()
  findAll(@Req() request: AuthenticatedRequest, @Query() query: ScopedListQueryDto) {
    return this.profiles.findAll(request.user, query);
  }

  @Get(':userId')
  findOne(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.profiles.findOne(userId, request.user);
  }
}
