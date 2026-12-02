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

import { fromCents, MONEY_LIMIT, roundMoney, toCents } from '../../common/utils/money';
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

@Injectable()
export class MoneyAdjustmentsService {
  constructor(
    @InjectRepository(MoneyAdjustment)
    private readonly adjustments: Repository<MoneyAdjustment>,
  ) {}

  async create(dto: CreateMoneyAdjustmentDto, actor: User) {
    const operatorId = this.resolveOperator(actor, dto.operatorId);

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

      const isCash = dto.target === AdjustmentTarget.RealActualCash;
      const initial = isCash
        ? operator.realInitialCashInUsd
        : operator.electronicInitialBalanceInUsd;

      if (initial === null) {
        throw new ConflictException('Set the initial amount before making adjustments');
      }

      const field = actualFields[dto.target][dto.currency];
      const before = operator[field];
      const delta = dto.adjustmentType === AdjustmentType.Positive
        ? toCents(amount)
        : -toCents(amount);
      const after = toCents(before) + delta;

      if (after < 0n) {
        throw new BadRequestException('Adjustment would take the amount below zero');
      }

      if (after > toCents(MONEY_LIMIT)) {
        throw new BadRequestException('Adjustment would exceed the supported amount');
      }

      await operators.update(operatorId, { [field]: fromCents(after) });

      const adjustment = adjustments.create({
        id: randomUUID(),
        operatorId,
        userId: actor.id,
        target: dto.target,
        adjustmentType: dto.adjustmentType,
        adjustmentAmount: amount,
        currency: dto.currency,
        amountBeforeAdjustment: before,
        amountAfterAdjustment: fromCents(after),
      });

      const saved = await adjustments.save(adjustment);
      saved.user = actor;

      return this.toResponse(saved);
    });
  }

  async findAll(actor: User, requestedOperatorId?: string) {
    const operatorId = this.resolveOperator(actor, requestedOperatorId);
    const adjustments = await this.adjustments.find({
      where: operatorId ? { operatorId } : {},
      relations: { user: true },
      order: { createdAt: 'DESC', id: 'ASC' },
    });

    return adjustments.map((adjustment) => this.toResponse(adjustment));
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
      user: toUserResponse(adjustment.user),
      target: adjustment.target,
      adjustmentType: adjustment.adjustmentType,
      adjustmentAmount: adjustment.adjustmentAmount,
      currency: adjustment.currency,
      amountBeforeAdjustment: adjustment.amountBeforeAdjustment,
      amountAfterAdjustment: adjustment.amountAfterAdjustment,
      createdAt: adjustment.createdAt,
    };
  }
}
