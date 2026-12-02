import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ScopedListQueryDto } from '../common/dto/scoped-list-query.dto';
import { operatorFilter, userFilter, dateFilters } from '../common/database/list-filters';

import { assertWalletReader, walletScope } from '../common/permissions/operator-access';
import { toUserResponse } from '../users/dto/user-response.dto';
import { User } from '../users/entities/user.entity';
import { Agent } from './entities/agent.entity';

@Injectable()
export class AgentsService {
  constructor(
    @InjectRepository(Agent)
    private readonly profiles: Repository<Agent>,
  ) {}

  async findAll(actor: User, filters: ScopedListQueryDto) {
    operatorFilter(actor, filters.operatorId);
    userFilter(actor, filters.userId);

    const query = this.profiles.createQueryBuilder('profile').leftJoinAndSelect('profile.user', 'user');
    const scope = walletScope(actor);

    if (scope.operatorId) query.andWhere('profile.operatorId = :scope', { scope: scope.operatorId });
    if (scope.userId) query.andWhere('profile.userId = :self', { self: scope.userId });
    if (filters.operatorId) query.andWhere('profile.operatorId = :operatorId', { operatorId: filters.operatorId });
    if (filters.userId) query.andWhere('profile.userId = :userId', { userId: filters.userId });
    if (filters.search) query.andWhere('(user.name ILIKE :search OR user.phoneNumber ILIKE :search)', { search: `%${filters.search}%` });

    const profiles = await dateFilters(query, 'profile', filters)
      .orderBy('profile.createdAt', 'DESC').addOrderBy('profile.userId', 'ASC')
      .take(filters.limit).skip(filters.offset).getMany();

    return profiles.map((profile) => this.toResponse(profile));
  }

  async findOne(userId: string, actor: User) {
    const profile = await this.profiles.findOne({
      where: { userId },
      relations: { user: true },
    });

    if (!profile) {
      throw new NotFoundException('Agent profile not found');
    }

    assertWalletReader(actor, userId, profile.operatorId);

    return this.toResponse(profile);
  }

  private toResponse(profile: Agent) {
    return {
      ...toUserResponse(profile.user),
      agentCashBalance: { usdBalance: profile.cashUsd, cdfBalance: profile.cashCdf },
      agentElectronicBalance: { usdBalance: profile.electronicUsd, cdfBalance: profile.electronicCdf },
    };
  }
}
