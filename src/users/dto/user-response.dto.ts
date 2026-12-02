import { User } from '../entities/user.entity';

export function toUserResponse(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email ?? null,
    phoneNumber: user.phoneNumber,
    countryNumberPrefix: user.countryNumberPrefix,
    role: user.role,
    operatorId: user.operatorId ?? null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
