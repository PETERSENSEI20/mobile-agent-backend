import { Controller, Get, Query, Param, ParseUUIDPipe, Req, UseGuards } from '@nestjs/common';

import { ScopedListQueryDto } from '../common/dto/scoped-list-query.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { OperatorClientsService } from './operator-clients.service';

@Controller('operator-clients')
@UseGuards(JwtAuthGuard)
export class OperatorClientsController {
  constructor(private readonly profiles: OperatorClientsService) {}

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
