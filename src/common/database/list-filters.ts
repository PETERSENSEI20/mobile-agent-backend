import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

import { PageQueryDto } from '../dto/page-query.dto';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/enums/user-role.enum';

export function dateFilters<T extends ObjectLiteral>(query: SelectQueryBuilder<T>, alias: string, filters: PageQueryDto) {
  if (filters.from && filters.to && new Date(filters.from) > new Date(filters.to)) {
    throw new BadRequestException('from must not be after to');
  }

  if (filters.from) {
    query.andWhere(`${alias}.createdAt >= :from`, { from: filters.from });
  }

  if (filters.to) {
    query.andWhere(`${alias}.createdAt <= :to`, { to: filters.to });
  }

  return query;
}

export function pageFilters<T extends ObjectLiteral>(query: SelectQueryBuilder<T>, alias: string, filters: PageQueryDto) {
  return dateFilters(query, alias, filters)
    .orderBy(`${alias}.createdAt`, 'DESC')
    .addOrderBy(`${alias}.id`, 'ASC')
    .take(filters.limit ?? 50)
    .skip(filters.offset ?? 0);
}

export function operatorFilter(actor: User, operatorId?: string): void {
  if (actor.role !== UserRole.SuperAdmin && operatorId && operatorId !== actor.operatorId) {
    throw new ForbiddenException('You cannot access another operator data');
  }
}

export function userFilter(actor: User, userId?: string): void {
  if (![UserRole.SuperAdmin, UserRole.Admin].includes(actor.role) && userId && userId !== actor.id) {
    throw new ForbiddenException('You can only access your own data');
  }
}
