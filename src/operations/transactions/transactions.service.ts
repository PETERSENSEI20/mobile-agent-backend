import { pageFilters } from '../../common/database/list-filters';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { compare } from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { Repository } from 'typeorm';

import { Agent } from '../../agents/entities/agent.entity';
import { changeAmount, convertCash, fromCents, MONEY_LIMIT, percentageFee, toCents } from '../../common/utils/money';
import { OperatorClient } from '../../operator-clients/entities/operator-client.entity';
import { OperatorSetting } from '../../operator-settings/entities/operator-setting.entity';
import { Operator } from '../../operators/entities/operator.entity';
import { toUserResponse } from '../../users/dto/user-response.dto';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/enums/user-role.enum';
import { Currency } from '../money-adjustments/enums/currency.enum';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { ListTransactionsDto } from './dto/list-transactions.dto';
import { BalanceChange, Transaction } from './entities/transaction.entity';
import { TransactionType } from './enums/transaction-type.enum';
import { USER_PASSWORD_PATTERN } from '../../common/constants/credentials';
import { normalizePhoneNumber } from '../../users/utils/phone-number';
import { LookupRecipientDto } from './dto/lookup-recipient.dto';

@Injectable()
export class TransactionsService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
  ) {}

  async lookupRecipient(dto: LookupRecipientDto, actor: User) {
    const deposit = dto.transactionType === TransactionType.ClientDeposit;
    if (!actor.operatorId || actor.role !== (deposit ? UserRole.Agent : UserRole.User)) {
      throw new ForbiddenException('Only the sending agent or client may look up a recipient');
    }
    const recipient = await this.transactions.manager.getRepository(User).findOneBy({
      phoneNumber: normalizePhoneNumber(dto.phoneNumber.replace(/[ ()-]/g, ''), dto.countryNumberPrefix),
      countryNumberPrefix: dto.countryNumberPrefix,
      operatorId: actor.operatorId,
      role: dto.transactionType === TransactionType.ClientWithdraw ? UserRole.Agent : UserRole.User,
    });
    if (!recipient || recipient.id === actor.id) throw new NotFoundException('Transaction recipient not found');
    return {
      id: recipient.id,
      name: recipient.name,
      role: recipient.role,
      phoneNumber: recipient.phoneNumber,
      countryNumberPrefix: recipient.countryNumberPrefix,
    };
  }

  async create(dto: CreateTransactionDto, actor: User) {
    const isDeposit = dto.transactionType === TransactionType.ClientDeposit;
    const isTransfer = dto.transactionType === TransactionType.ClientToClientTransaction;
    const expectedSenderRole = isDeposit ? UserRole.Agent : UserRole.User;

    if (actor.id !== dto.sendingPersonId || actor.role !== expectedSenderRole || !actor.operatorId) {
      throw new ForbiddenException('Transactions must be initiated by the sending agent or client');
    }

    if (dto.sendingPersonId === dto.receivingPersonId) {
      throw new BadRequestException('Sender and recipient must be different users');
    }

    if (isTransfer && dto.cashCurrency !== undefined) {
      throw new BadRequestException('Client-to-client transfers do not have a cash currency');
    }

    const principal = toCents(dto.transactionAmount);

    if (principal <= 0n) {
      throw new BadRequestException('Transaction amount must round to at least 0.01');
    }

    const cashCurrency = isTransfer ? null : dto.cashCurrency ?? dto.transactionCurrency;
    return this.transactions.manager.transaction(async (manager) => {
      const operators = manager.getRepository(Operator);
      const transactions = manager.getRepository(Transaction);
      const operator = await operators.findOne({
        where: { id: actor.operatorId! },
        lock: { mode: 'pessimistic_write' },
      });

      if (!operator) {
        throw new NotFoundException('Operator not found');
      }

      const people = new Map<string, User>();

      for (const id of [dto.sendingPersonId, dto.receivingPersonId].sort()) {
        const query = manager.getRepository(User).createQueryBuilder('user')
          .where('user.id = :id', { id })
          .setLock('pessimistic_write');

        if (id === dto.sendingPersonId) {
          query.addSelect('user.password');
        }

        const person = await query.getOne();

        if (!person) {
          throw new NotFoundException('Transaction participant not found');
        }

        people.set(id, person);
      }

      const sender = people.get(dto.sendingPersonId)!;
      const recipient = people.get(dto.receivingPersonId)!;
      const expectedRecipientRole = dto.transactionType === TransactionType.ClientWithdraw
        ? UserRole.Agent
        : UserRole.User;

      if (
        sender.role !== expectedSenderRole || recipient.role !== expectedRecipientRole ||
        sender.operatorId !== operator.id || recipient.operatorId !== operator.id
      ) {
        throw new BadRequestException('Participants must have the correct roles and belong to the same operator');
      }

      if (
        !USER_PASSWORD_PATTERN.test(dto.password) ||
        !(await compare(dto.password, sender.password))
      ) {
        throw new UnauthorizedException('Invalid transaction password');
      }

      const existing = await transactions.findOne({
        where: { createdById: actor.id, requestId: dto.requestId },
        relations: { sendingPerson: true, receivingPerson: true, createdBy: true },
      });

      if (existing) {
        const sameRequest = existing.sendingPersonId === dto.sendingPersonId
          && existing.receivingPersonId === dto.receivingPersonId
          && existing.transactionType === dto.transactionType
          && toCents(existing.transactionAmount) === principal
          && existing.transactionCurrency === dto.transactionCurrency
          && existing.cashCurrency === cashCurrency;

        if (!sameRequest) {
          throw new ConflictException('requestId was already used for a different transaction');
        }

        return this.toResponse(existing, actor);
      }

      const settings = await manager.getRepository(OperatorSetting).findOneBy({ operatorId: operator.id });

      if (!settings) {
        throw new ConflictException('Operator settings have not been initialized');
      }

      if (
        !settings.allowedCurrencies.includes(dto.transactionCurrency) ||
        (cashCurrency !== null && !settings.allowedCurrencies.includes(cashCurrency))
      ) {
        throw new BadRequestException('Currency is not enabled by this operator');
      }

      const feePercentage = isDeposit ? 0
        : isTransfer ? settings.clientToClientTransactionFee : settings.clientWithdrawFee;
      const fees = percentageFee(principal, feePercentage);
      let cash = isTransfer ? null : principal;
      let exchangeRate: number | null = null;

      if (cashCurrency !== null && cashCurrency !== dto.transactionCurrency) {
        if (settings.exchangeRate === null) {
          throw new ConflictException('The operator must configure an exchange rate before conversion');
        }

        exchangeRate = settings.exchangeRate;
        cash = convertCash(principal, exchangeRate, dto.transactionCurrency === Currency.USD);
      }

      if (cash !== null && (cash <= 0n || cash > toCents(MONEY_LIMIT))) {
        throw new BadRequestException('Converted cash amount is outside the supported range');
      }

      const changes: BalanceChange[] = [];
      const electronicCurrency = dto.transactionCurrency;

      const record = (
        ownerId: string,
        wallet: BalanceChange['wallet'],
        currency: Currency,
        before: number,
        delta: bigint,
      ): number => {
        const after = changeAmount(before, delta);

        changes.push({ ownerId, wallet, currency, amountBefore: before, amountAfter: after });

        return after;
      };

      const clients = manager.getRepository(OperatorClient);
      const clientUsers = isDeposit ? [recipient] : isTransfer ? [sender, recipient] : [sender];
      const clientProfiles = new Map<string, OperatorClient>();

      for (const person of clientUsers.sort((left, right) => left.id.localeCompare(right.id))) {
        const profile = await clients.findOne({
          where: { userId: person.id, operatorId: operator.id },
          lock: { mode: 'pessimistic_write' },
        });

        if (!profile) {
          throw new ConflictException('Client profile is missing');
        }

        clientProfiles.set(person.id, profile);
      }

      const clientField = electronicCurrency === Currency.USD ? 'usdBalance' : 'cdfBalance';
      const client = clientProfiles.get(isDeposit ? recipient.id : sender.id)!;

      client[clientField] = record(
        client.userId,
        'userBalance',
        electronicCurrency,
        client[clientField],
        isDeposit ? principal : -(principal + fees),
      );

      let feeRecipientType: Transaction['feeRecipientType'] = null;
      let feeRecipientId: string | null = null;

      if (isTransfer) {
        const receivingClient = clientProfiles.get(recipient.id)!;

        receivingClient[clientField] = record(
          recipient.id, 'userBalance', electronicCurrency, receivingClient[clientField], principal,
        );

      } else {
        const agentUser = isDeposit ? sender : recipient;
        const agents = manager.getRepository(Agent);
        const agent = await agents.findOne({
          where: { userId: agentUser.id, operatorId: operator.id },
          lock: { mode: 'pessimistic_write' },
        });

        if (!agent) {
          throw new ConflictException('Agent profile is missing');
        }

        const electronicField = electronicCurrency === Currency.USD ? 'electronicUsd' : 'electronicCdf';
        const cashField = cashCurrency === Currency.USD ? 'cashUsd' : 'cashCdf';

        agent[electronicField] = record(
          agent.userId, 'agentElectronicBalance', electronicCurrency,
          agent[electronicField], isDeposit ? -principal : principal,
        );

        agent[cashField] = record(
          agent.userId, 'agentCashBalance', cashCurrency!,
          agent[cashField], isDeposit ? cash! : -cash!,
        );

        await agents.save(agent);
      }

      if (!isDeposit) {
        feeRecipientType = 'operator';
        feeRecipientId = operator.id;

        if (fees > 0n) {
          if (operator.electronicInitialBalanceInUsd === null) {
            throw new ConflictException('Initialize the operator electronic balance before collecting fees');
          }

          const field = electronicCurrency === Currency.USD
            ? 'electronicActualBalanceInUsd'
            : 'electronicActualBalanceInCdf';

          operator[field] = record(operator.id, 'operatorElectronicBalance', electronicCurrency, operator[field], fees);
          await operators.update(operator.id, { [field]: operator[field] });
        }
      }

      for (const profile of clientProfiles.values()) {
        await clients.save(profile);
      }

      const transaction = transactions.create({
        id: randomUUID(),
        requestId: dto.requestId,
        operatorId: operator.id,
        sendingPersonId: sender.id,
        receivingPersonId: recipient.id,
        createdById: actor.id,
        transactionType: dto.transactionType,
        transactionAmount: fromCents(principal),
        transactionCurrency: electronicCurrency,
        cashCurrency,
        cashAmount: cash === null ? null : fromCents(cash),
        exchangeRate,
        fees: fromCents(fees),
        feePercentage,
        feeRecipientType,
        feeRecipientId,
        feeAllocationVersion: 2,
        balanceChanges: changes,
      });

      const saved = await transactions.save(transaction);
      saved.sendingPerson = sender;
      saved.receivingPerson = recipient;
      saved.createdBy = sender;

      return this.toResponse(saved, actor);
    });
  }

  async findAll(query: ListTransactionsDto, actor: User) {
    if (actor.role === UserRole.Admin && !actor.operatorId) {
      throw new ForbiddenException('Admin must belong to an operator');
    }

    const isManager = actor.role === UserRole.SuperAdmin || actor.role === UserRole.Admin;

    if (actor.role !== UserRole.SuperAdmin && query.operatorId && query.operatorId !== actor.operatorId) {
      throw new ForbiddenException('You cannot view another operator transactions');
    }

    const operatorId = actor.role === UserRole.SuperAdmin ? query.operatorId : actor.operatorId;

    const queryBuilder = this.transactions.createQueryBuilder('transaction')
      .leftJoinAndSelect('transaction.sendingPerson', 'sender')
      .leftJoinAndSelect('transaction.receivingPerson', 'recipient')
      .leftJoinAndSelect('transaction.createdBy', 'actor');

    if (operatorId) queryBuilder.andWhere('transaction.operatorId = :operatorId', { operatorId });
    if (!isManager) queryBuilder.andWhere('(transaction.sendingPersonId = :self OR transaction.receivingPersonId = :self)', { self: actor.id });
    if (query.transactionType) queryBuilder.andWhere('transaction.transactionType = :type', { type: query.transactionType });
    if (query.sendingPersonId) queryBuilder.andWhere('transaction.sendingPersonId = :sender', { sender: query.sendingPersonId });
    if (query.receivingPersonId) queryBuilder.andWhere('transaction.receivingPersonId = :recipient', { recipient: query.receivingPersonId });
    if (query.currency) queryBuilder.andWhere('transaction.transactionCurrency = :currency', { currency: query.currency });

    const transactions = await pageFilters(queryBuilder, 'transaction', query).getMany();

    return transactions.map((transaction) => this.toResponse(transaction, actor));
  }

  async findOne(id: string, actor: User) {
    const transaction = await this.transactions.findOne({
      where: { id },
      relations: { sendingPerson: true, receivingPerson: true, createdBy: true },
    });

    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    const isManager = actor.role === UserRole.SuperAdmin
      || (actor.role === UserRole.Admin && actor.operatorId === transaction.operatorId);
    const isParticipant = [transaction.sendingPersonId, transaction.receivingPersonId].includes(actor.id);

    if (!isManager && !isParticipant) {
      throw new ForbiddenException('You cannot view this transaction');
    }

    return this.toResponse(transaction, actor);
  }

  private counterparty(user: User) {
    return { id: user.id, name: user.name, role: user.role };
  }

  private toResponse(transaction: Transaction, actor: User) {
    const isManager = actor.role === UserRole.SuperAdmin
      || (actor.role === UserRole.Admin && actor.operatorId === transaction.operatorId);

    return {
      id: transaction.id,
      requestId: transaction.requestId,
      operatorId: transaction.operatorId,
      transactionType: transaction.transactionType,
      transactionAmount: transaction.transactionAmount,
      transactionCurrency: transaction.transactionCurrency,
      sendingPerson: isManager || transaction.sendingPersonId === actor.id ? toUserResponse(transaction.sendingPerson) : this.counterparty(transaction.sendingPerson),
      receivingPerson: isManager || transaction.receivingPersonId === actor.id ? toUserResponse(transaction.receivingPerson) : this.counterparty(transaction.receivingPerson),
      createdBy: isManager || transaction.createdById === actor.id ? toUserResponse(transaction.createdBy) : this.counterparty(transaction.createdBy),
      cashCurrency: transaction.cashCurrency,
      cashAmount: transaction.cashAmount,
      exchangeRate: transaction.exchangeRate,
      fees: transaction.fees,
      feePercentage: transaction.feePercentage,
      feeCurrency: transaction.transactionCurrency,
      feeReallocatedAt: transaction.feeReallocatedAt ?? null,
      originalFeeRecipient: transaction.feeReallocatedAt ? { type: transaction.feeRecipientType, id: transaction.feeRecipientId } : undefined,
      feeRecipient: transaction.feeReallocatedAt ? { type: 'operator', id: transaction.operatorId } : transaction.feeRecipientType === null ? null : {
        type: transaction.feeRecipientType,
        id: transaction.feeRecipientId,
      },
      balanceChanges: isManager ? transaction.balanceChanges
        : transaction.balanceChanges.filter((change) => change.ownerId === actor.id),
      createdAt: transaction.createdAt,
    };
  }
}
