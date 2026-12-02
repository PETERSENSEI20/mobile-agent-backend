import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Req, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { UpdateOperatorSettingsDto } from './dto/update-operator-settings.dto';
import { OperatorSettingsService } from './operator-settings.service';

@Controller('operator-settings')
@UseGuards(JwtAuthGuard)
export class OperatorSettingsController {
  constructor(private readonly settings: OperatorSettingsService) {}

  @Get(':operatorId')
  findOne(
    @Param('operatorId', ParseUUIDPipe) operatorId: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.settings.findOne(operatorId, request.user);
  }

  @Patch(':operatorId')
  update(
    @Param('operatorId', ParseUUIDPipe) operatorId: string,
    @Body() dto: UpdateOperatorSettingsDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.settings.update(operatorId, dto, request.user);
  }
}
