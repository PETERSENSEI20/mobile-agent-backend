import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { assertOperatorManager } from '../common/permissions/operator-access';
import { Operator } from '../operators/entities/operator.entity';
import { User } from '../users/entities/user.entity';
import { UpdateOperatorSettingsDto } from './dto/update-operator-settings.dto';
import { OperatorSetting } from './entities/operator-setting.entity';

@Injectable()
export class OperatorSettingsService {
  constructor(
    @InjectRepository(OperatorSetting)
    private readonly settings: Repository<OperatorSetting>,
  ) {}

  async findOne(operatorId: string, actor: User) {
    if (actor.operatorId !== operatorId) {
      assertOperatorManager(actor, operatorId);
    }

    const settings = await this.settings.findOneBy({ operatorId });

    if (!settings) {
      throw new NotFoundException('Operator settings not found');
    }

    return this.toResponse(settings);
  }

  async update(operatorId: string, dto: UpdateOperatorSettingsDto, actor: User) {
    assertOperatorManager(actor, operatorId);

    const changes = Object.fromEntries(
      Object.entries(dto).filter(([, value]) => value !== undefined),
    );

    await this.settings.manager.transaction(async (manager) => {
      const operator = await manager.getRepository(Operator).findOne({
        where: { id: operatorId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!operator) {
        throw new NotFoundException('Operator not found');
      }

      if (Object.keys(changes).length) {
        await manager.getRepository(OperatorSetting).update(operatorId, changes);
      }
    });

    return this.findOne(operatorId, actor);
  }

  private toResponse(settings: OperatorSetting) {
    return {
      operatorId: settings.operatorId,
      allowedCurrencies: settings.allowedCurrencies,
      exchangeRate: settings.exchangeRate,
      clientWithdrawFee: settings.clientWithdrawFee,
      clientToClientTransactionFee: settings.clientToClientTransactionFee,
      updatedAt: settings.updatedAt,
    };
  }
}
