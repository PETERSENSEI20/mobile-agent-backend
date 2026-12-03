import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ScopedListQueryDto } from '../common/dto/scoped-list-query.dto';
import { operatorFilter, userFilter, dateFilters } from '../common/database/list-filters';

import { assertWalletReader, walletScope } from '../common/permissions/operator-access';
import { toUserResponse } from '../users/dto/user-response.dto';
import { User } from '../users/entities/user.entity';
import { OperatorClient } from './entities/operator-client.entity';
import { UserRole } from '../users/enums/user-role.enum';

@Injectable()
export class OperatorClientsService {
  constructor(
    @InjectRepository(OperatorClient)
    private readonly profiles: Repository<OperatorClient>,
  ) {}

  async findAll(actor: User, filters: ScopedListQueryDto) {
    operatorFilter(actor, filters.operatorId);
    if (actor.role !== UserRole.Agent) {
      userFilter(actor, filters.userId);
    } else if (!actor.operatorId) {
      throw new ForbiddenException('An operator membership is required');
    }

    const query = this.profiles.createQueryBuilder('profile').leftJoinAndSelect('profile.user', 'user');
    const scope = actor.role === UserRole.Agent
      ? { operatorId: actor.operatorId! }
      : walletScope(actor);

    if (scope.operatorId) query.andWhere('profile.operatorId = :scope', { scope: scope.operatorId });
    if (scope.userId) query.andWhere('profile.userId = :self', { self: scope.userId });
    if (filters.operatorId) query.andWhere('profile.operatorId = :operatorId', { operatorId: filters.operatorId });
    if (filters.userId) query.andWhere('profile.userId = :userId', { userId: filters.userId });
    if (filters.search) query.andWhere('(user.name ILIKE :search OR user.phoneNumber ILIKE :search)', { search: `%${filters.search}%` });

    const profiles = await dateFilters(query, 'profile', filters)
      .orderBy('profile.createdAt', 'DESC').addOrderBy('profile.userId', 'ASC')
      .take(filters.limit).skip(filters.offset).getMany();

    return profiles.map((profile) => this.toResponse(profile, actor));
  }

  async findOne(userId: string, actor: User) {
    const profile = await this.profiles.findOne({
      where: { userId },
      relations: { user: true },
    });

    if (!profile) {
      throw new NotFoundException('OperatorClient profile not found');
    }

    const isOperatorAgent = actor.role === UserRole.Agent
      && Boolean(actor.operatorId)
      && actor.operatorId === profile.operatorId;

    if (!isOperatorAgent) {
      assertWalletReader(actor, userId, profile.operatorId);
    }

    return this.toResponse(profile, actor);
  }

  private toResponse(profile: OperatorClient, actor: User) {
    if (actor.role === UserRole.Agent) {
      return toUserResponse(profile.user);
    }

    return {
      ...toUserResponse(profile.user),
      userBalance: { usdBalance: profile.usdBalance, cdfBalance: profile.cdfBalance },
    };
  }
}
