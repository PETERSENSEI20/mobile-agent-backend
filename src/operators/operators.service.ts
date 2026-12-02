import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { QueryFailedError, Repository } from 'typeorm';

import { CreateOperatorDto } from './dto/create-operator.dto';
import { UpdateOperatorDto } from './dto/update-operator.dto';
import { Operator } from './entities/operator.entity';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/enums/user-role.enum';
import { toUserResponse } from '../users/dto/user-response.dto';
import { ListOperatorsDto } from './dto/list-operators.dto';
import { operatorFilter, pageFilters } from '../common/database/list-filters';
import { assertOperatorManager } from '../common/permissions/operator-access';
import { roundMoney } from '../common/utils/money';

@Injectable()
export class OperatorsService {
  constructor(
    @InjectRepository(Operator)
    private readonly operators: Repository<Operator>,
  ) {}

  private assertSuperAdmin(actor: User): void {
    if (actor.role !== UserRole.SuperAdmin) {
      throw new ForbiddenException('Only superAdmin can manage operators');
    }
  }

  async create(dto: CreateOperatorDto, actor: User) {
    this.assertSuperAdmin(actor);

    const operator = this.operators.create({
      id: randomUUID(),
      name: dto.name,
      country: dto.country,
      specificNumbers: dto.specificNumbers,
      realInitialCashInUsd: null,
      realInitialCashInCdf: null,
      electronicInitialBalanceInUsd: null,
      electronicInitialBalanceInCdf: null,
      realActualCashInUsd: 0,
      realActualCashInCdf: 0,
      electronicActualBalanceInUsd: 0,
      electronicActualBalanceInCdf: 0,
    });

    this.initializeAmounts(operator, dto);

    return this.toResponse(await this.operators.save(operator));
  }

  async findAll(actor: User, filters: ListOperatorsDto) {
    assertOperatorManager(actor, actor.operatorId ?? '');
    operatorFilter(actor, filters.operatorId);

    const query = this.operators.createQueryBuilder('operator').leftJoinAndSelect('operator.users', 'user');

    if (actor.role !== UserRole.SuperAdmin) query.andWhere('operator.id = :scope', { scope: actor.operatorId });
    if (filters.operatorId) query.andWhere('operator.id = :operatorId', { operatorId: filters.operatorId });
    if (filters.search) query.andWhere('operator.name ILIKE :search', { search: `%${filters.search}%` });
    if (filters.country) query.andWhere('operator.country = :country', { country: filters.country });

    return (await pageFilters(query, 'operator', filters).getMany()).map((operator) => this.toResponse(operator));
  }

  async findOne(id: string, actor: User) {
    assertOperatorManager(actor, id);

    if (actor.role !== UserRole.SuperAdmin && actor.operatorId !== id) {
      throw new ForbiddenException('You can only view your own operator');
    }

    const operator = await this.operators.findOne({
      where: { id },
      relations: { users: true },
    });

    if (!operator) {
      throw new NotFoundException('Operator not found');
    }

    return this.toResponse(operator);
  }

  async update(id: string, dto: UpdateOperatorDto, actor: User) {
    const isSuperAdmin = actor.role === UserRole.SuperAdmin;
    const isOwnAdmin = actor.role === UserRole.Admin && actor.operatorId === id;

    if (!isSuperAdmin && !isOwnAdmin) {
      throw new ForbiddenException('Only superAdmin or this operator admin can initialize money');
    }

    const changesDetails = dto.name !== undefined
      || dto.country !== undefined
      || dto.specificNumbers !== undefined;

    if (!isSuperAdmin && changesDetails) {
      throw new ForbiddenException('Only superAdmin can modify operator details');
    }

    await this.operators.manager.transaction(async (manager) => {
      const operators = manager.getRepository(Operator);
      const operator = await operators.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });

      if (!operator) {
        throw new NotFoundException('Operator not found');
      }

      this.initializeAmounts(operator, dto);

      if (dto.name !== undefined) {
        operator.name = dto.name;
      }

      if (dto.country !== undefined) {
        operator.country = dto.country;
      }

      if (dto.specificNumbers !== undefined) {
        operator.specificNumbers = dto.specificNumbers;
      }

      if (Object.values(dto).some((value) => value !== undefined)) {
        await operators.save(operator);
      }
    }).catch((error: unknown) => {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { constraint?: string }).constraint === 'CHK_operators_in_use_prefixes'
      ) {
        throw new ConflictException('Cannot remove specific numbers used by existing operator users');
      }

      throw error;
    });

    return this.findOne(id, actor);
  }

  async remove(id: string, actor: User): Promise<void> {
    this.assertSuperAdmin(actor);

    try {
      const result = await this.operators.delete(id);

      if (!result.affected) {
        throw new NotFoundException('Operator not found');
      }
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === '23503'
      ) {
        throw new ConflictException(
          'Operators with linked users or recorded operations cannot be deleted',
        );
      }

      throw error;
    }
  }

  private initializeAmounts(operator: Operator, dto: UpdateOperatorDto): void {
    if (dto.realInitialCash !== undefined) {
      if (
        operator.realInitialCashInUsd !== null ||
        operator.realInitialCashInCdf !== null
      ) {
        throw new ConflictException('Initial real cash has already been set');
      }

      const usd = roundMoney(dto.realInitialCash.cashInUsd);
      const cdf = roundMoney(dto.realInitialCash.cashInCdf);

      if (usd < 0 || cdf < 0) {
        throw new BadRequestException('Initial amounts cannot be negative');
      }

      operator.realInitialCashInUsd = usd;
      operator.realInitialCashInCdf = cdf;
      operator.realActualCashInUsd = usd;
      operator.realActualCashInCdf = cdf;
    }

    if (dto.electronicInitialBalance !== undefined) {
      if (
        operator.electronicInitialBalanceInUsd !== null ||
        operator.electronicInitialBalanceInCdf !== null
      ) {
        throw new ConflictException('Initial electronic balance has already been set');
      }

      const usd = roundMoney(dto.electronicInitialBalance.balanceInUsd);
      const cdf = roundMoney(dto.electronicInitialBalance.balanceInCdf);

      if (usd < 0 || cdf < 0) {
        throw new BadRequestException('Initial amounts cannot be negative');
      }

      operator.electronicInitialBalanceInUsd = usd;
      operator.electronicInitialBalanceInCdf = cdf;
      operator.electronicActualBalanceInUsd = usd;
      operator.electronicActualBalanceInCdf = cdf;
    }
  }

  private toResponse(operator: Operator) {
    return {
      id: operator.id,
      name: operator.name,
      country: operator.country,
      specificNumbers: operator.specificNumbers,

      realInitialCash: operator.realInitialCashInUsd === null ? null : {
        cashInUsd: operator.realInitialCashInUsd,
        cashInCdf: operator.realInitialCashInCdf,
      },

      realActualCash: {
        cashInUsd: operator.realActualCashInUsd,
        cashInCdf: operator.realActualCashInCdf,
      },

      electronicInitialBalance: operator.electronicInitialBalanceInUsd === null ? null : {
        balanceInUsd: operator.electronicInitialBalanceInUsd,
        balanceInCdf: operator.electronicInitialBalanceInCdf,
      },

      electronicActualBalance: {
        balanceInUsd: operator.electronicActualBalanceInUsd,
        balanceInCdf: operator.electronicActualBalanceInCdf,
      },

      users: (operator.users ?? []).map(toUserResponse),
      createdAt: operator.createdAt,
      updatedAt: operator.updatedAt,
    };
  }
}
