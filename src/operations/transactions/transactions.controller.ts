import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../../auth/jwt-auth.guard';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { ListTransactionsDto } from './dto/list-transactions.dto';
import { TransactionsService } from './transactions.service';
import { LookupRecipientDto } from './dto/lookup-recipient.dto';

@Controller('operations/transactions')
@UseGuards(JwtAuthGuard)
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  @Post('recipient-lookup')
  @HttpCode(200)
  lookupRecipient(@Body() dto: LookupRecipientDto, @Req() request: AuthenticatedRequest) {
    return this.transactions.lookupRecipient(dto, request.user);
  }

  @Post()
  create(@Body() dto: CreateTransactionDto, @Req() request: AuthenticatedRequest) {
    return this.transactions.create(dto, request.user);
  }

  @Get()
  findAll(@Query() query: ListTransactionsDto, @Req() request: AuthenticatedRequest) {
    return this.transactions.findAll(query, request.user);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.transactions.findOne(id, request.user);
  }
}
