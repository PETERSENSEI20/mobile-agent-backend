import { pageFilters } from '../../common/database/list-filters';
import { ListMoneyAdjustmentsDto } from './dto/list-money-adjustments.dto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { Repository } from 'typeorm';

import { changeAmount, roundMoney, toCents } from '../../common/utils/money';
import { Agent } from '../../agents/entities/agent.entity';
import { Operator } from '../../operators/entities/operator.entity';
import { toUserResponse } from '../../users/dto/user-response.dto';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/enums/user-role.enum';
import { CreateMoneyAdjustmentDto } from './dto/create-money-adjustment.dto';
import { MoneyAdjustment } from './entities/money-adjustment.entity';
import { AdjustmentTarget } from './enums/adjustment-target.enum';
import { AdjustmentType } from './enums/adjustment-type.enum';
import { Currency } from './enums/currency.enum';

const actualFields = {
  [AdjustmentTarget.RealActualCash]: {
    [Currency.USD]: 'realActualCashInUsd',
    [Currency.CDF]: 'realActualCashInCdf',
  },
  [AdjustmentTarget.ElectronicActualBalance]: {
    [Currency.USD]: 'electronicActualBalanceInUsd',
    [Currency.CDF]: 'electronicActualBalanceInCdf',
  },
} as const;

const agentFields = {
  [AdjustmentTarget.AgentCashBalance]: {
    [Currency.USD]: 'cashUsd',
    [Currency.CDF]: 'cashCdf',
  },
  [AdjustmentTarget.AgentElectronicBalance]: {
    [Currency.USD]: 'electronicUsd',
    [Currency.CDF]: 'electronicCdf',
  },
} as const;

@Injectable()
export class MoneyAdjustmentsService {
  constructor(
    @InjectRepository(MoneyAdjustment)
    private readonly adjustments: Repository<MoneyAdjustment>,
  ) {}

  async create(dto: CreateMoneyAdjustmentDto, actor: User) {
    const operatorId = this.resolveOperator(actor, dto.operatorId);
    const isAgentTarget = dto.target === AdjustmentTarget.AgentCashBalance
      || dto.target === AdjustmentTarget.AgentElectronicBalance;

    if (isAgentTarget !== (dto.agentId !== undefined)) {
      throw new BadRequestException('Specify agentId exactly when adjusting an agent balance');
    }

    if (!operatorId) {
      throw new BadRequestException('SuperAdmin must specify operatorId');
    }

    const amount = roundMoney(dto.adjustmentAmount);

    if (amount <= 0) {
      throw new BadRequestException('Adjustment amount must round to at least 0.01');
    }

    return this.adjustments.manager.transaction(async (manager) => {
      const operators = manager.getRepository(Operator);
      const adjustments = manager.getRepository(MoneyAdjustment);
      const operator = await operators.findOne({
        where: { id: operatorId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!operator) {
        throw new NotFoundException('Operator not found');
      }

      const isCash = dto.target === AdjustmentTarget.RealActualCash
        || dto.target === AdjustmentTarget.AgentCashBalance;
      const initial = isCash
        ? operator.realInitialCashInUsd
        : operator.electronicInitialBalanceInUsd;

      if (initial === null) {
        throw new ConflictException('Set the initial amount before making adjustments');
      }

      const reserveTarget = isCash ? AdjustmentTarget.RealActualCash : AdjustmentTarget.ElectronicActualBalance;
      const field = actualFields[reserveTarget][dto.currency];
      const delta = dto.adjustmentType === AdjustmentType.Positive
        ? toCents(amount)
        : -toCents(amount);

      let before = operator[field];
      let after: number;
      let reserveBefore: number | null = null;
      let reserveAfter: number | null = null;

      if (isAgentTarget) {
        const agentUser = await manager.getRepository(User).findOne({
          where: { id: dto.agentId },
          lock: { mode: 'pessimistic_write' },
        });

        if (!agentUser || agentUser.role !== UserRole.Agent || agentUser.operatorId !== operatorId) {
          throw new BadRequestException('Agent must belong to this operator');
        }

        const agents = manager.getRepository(Agent);
        const agent = await agents.findOne({
          where: { userId: dto.agentId!, operatorId },
          lock: { mode: 'pessimistic_write' },
        });

        if (!agent) {
          throw new NotFoundException('Agent profile not found');
        }

        const agentTarget = isCash
          ? AdjustmentTarget.AgentCashBalance
          : AdjustmentTarget.AgentElectronicBalance;
        const agentField = agentFields[agentTarget][dto.currency];

        before = agent[agentField];
        after = changeAmount(before, delta);
        reserveBefore = operator[field];
        reserveAfter = changeAmount(reserveBefore, -delta);

        agent[agentField] = after;

        await operators.update(operatorId, { [field]: reserveAfter });
        await agents.save(agent);
      } else {
        after = changeAmount(before, delta);

        await operators.update(operatorId, { [field]: after });
      }

      const adjustment = adjustments.create({
        id: randomUUID(),
        operatorId,
        userId: actor.id,
        reason: dto.reason.trim(),
        agentId: dto.agentId ?? null,
        target: dto.target,
        adjustmentType: dto.adjustmentType,
        adjustmentAmount: amount,
        currency: dto.currency,
        amountBeforeAdjustment: before,
        amountAfterAdjustment: after,
        reserveBeforeAdjustment: reserveBefore,
        reserveAfterAdjustment: reserveAfter,
      });

      const saved = await adjustments.save(adjustment);
      saved.user = actor;

      return this.toResponse(saved);
    });
  }

  async findAll(actor: User, filters: ListMoneyAdjustmentsDto) {
    const operatorId = this.resolveOperator(actor, filters.operatorId);
    const query = this.adjustments.createQueryBuilder('adjustment').leftJoinAndSelect('adjustment.user', 'user');

    if (operatorId) query.andWhere('adjustment.operatorId = :operatorId', { operatorId });
    if (filters.agentId) query.andWhere('adjustment.agentId = :agentId', { agentId: filters.agentId });
    if (filters.userId) query.andWhere('adjustment.userId = :userId', { userId: filters.userId });
    if (filters.target) query.andWhere('adjustment.target = :target', { target: filters.target });
    if (filters.adjustmentType) query.andWhere('adjustment.adjustmentType = :type', { type: filters.adjustmentType });
    if (filters.currency) query.andWhere('adjustment.currency = :currency', { currency: filters.currency });
    if (filters.search) query.andWhere('adjustment.reason ILIKE :search', { search: `%${filters.search}%` });

    return (await pageFilters(query, 'adjustment', filters).getMany()).map((adjustment) => this.toResponse(adjustment));
  }

  async findOne(id: string, actor: User) {
    const operatorId = this.resolveOperator(actor);
    const adjustment = await this.adjustments.findOne({
      where: { id },
      relations: { user: true },
    });

    if (!adjustment) {
      throw new NotFoundException('Money adjustment not found');
    }

    if (operatorId && adjustment.operatorId !== operatorId) {
      throw new ForbiddenException('You can only view adjustments for your operator');
    }

    return this.toResponse(adjustment);
  }

  private resolveOperator(
    actor: User,
    requestedOperatorId?: string,
  ): string | undefined {
    if (actor.role === UserRole.SuperAdmin) {
      return requestedOperatorId;
    }

    if (actor.role !== UserRole.Admin || !actor.operatorId) {
      throw new ForbiddenException('Only superAdmin or an operator admin can manage money adjustments');
    }

    if (requestedOperatorId && requestedOperatorId !== actor.operatorId) {
      throw new ForbiddenException('You can only adjust money for your operator');
    }

    return actor.operatorId;
  }

  private toResponse(adjustment: MoneyAdjustment) {
    return {
      id: adjustment.id,
      operatorId: adjustment.operatorId,
      userId: adjustment.userId,
      reason: adjustment.reason,
      agentId: adjustment.agentId ?? null,
      user: toUserResponse(adjustment.user),
      target: adjustment.target,
      adjustmentType: adjustment.adjustmentType,
      adjustmentAmount: adjustment.adjustmentAmount,
      currency: adjustment.currency,
      amountBeforeAdjustment: adjustment.amountBeforeAdjustment,
      amountAfterAdjustment: adjustment.amountAfterAdjustment,
      reserveBeforeAdjustment: adjustment.reserveBeforeAdjustment ?? null,
      reserveAfterAdjustment: adjustment.reserveAfterAdjustment ?? null,
      createdAt: adjustment.createdAt,
    };
  }
}
