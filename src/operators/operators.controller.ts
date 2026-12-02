import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Query,
  UseGuards,
} from '@nestjs/common';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { CreateOperatorDto } from './dto/create-operator.dto';
import { UpdateOperatorDto } from './dto/update-operator.dto';
import { ListOperatorsDto } from './dto/list-operators.dto';
import { OperatorsService } from './operators.service';

@Controller('operators')
@UseGuards(JwtAuthGuard)
export class OperatorsController {
  constructor(private readonly operators: OperatorsService) {}

  @Post()
  create(@Body() dto: CreateOperatorDto, @Req() request: AuthenticatedRequest) {
    return this.operators.create(dto, request.user);
  }

  @Get()
  findAll(@Req() request: AuthenticatedRequest, @Query() query: ListOperatorsDto) {
    return this.operators.findAll(request.user, query);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.operators.findOne(id, request.user);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOperatorDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.operators.update(id, dto, request.user);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.operators.remove(id, request.user);
  }
}
