import { ForbiddenException } from '@nestjs/common';

import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/enums/user-role.enum';

export function assertOperatorManager(actor: User, operatorId: string): void {
  if (actor.role === UserRole.SuperAdmin) {
    return;
  }

  if (actor.role === UserRole.Admin && actor.operatorId === operatorId) {
    return;
  }

  throw new ForbiddenException('Only superAdmin or this operator admin can perform this action');
}

export function assertWalletReader(actor: User, userId: string, operatorId: string): void {
  if (actor.id === userId) {
    return;
  }

  assertOperatorManager(actor, operatorId);
}

export function walletScope(actor: User) {
  if (actor.role === UserRole.SuperAdmin) {
    return {};
  }

  if (actor.role === UserRole.Admin && actor.operatorId) {
    return { operatorId: actor.operatorId };
  }

  return { userId: actor.id };
}
