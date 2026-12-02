import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../../auth/jwt-auth.guard';
import { CreateMoneyAdjustmentDto } from './dto/create-money-adjustment.dto';
import { ListMoneyAdjustmentsDto } from './dto/list-money-adjustments.dto';
import { MoneyAdjustmentsService } from './money-adjustments.service';

@Controller('operations/money-adjustments')
@UseGuards(JwtAuthGuard)
export class MoneyAdjustmentsController {
  constructor(private readonly adjustments: MoneyAdjustmentsService) {}

  @Post()
  create(
    @Body() dto: CreateMoneyAdjustmentDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.adjustments.create(dto, request.user);
  }

  @Get()
  findAll(
    @Query() query: ListMoneyAdjustmentsDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.adjustments.findAll(request.user, query.operatorId);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.adjustments.findOne(id, request.user);
  }
}
