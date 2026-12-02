import { User } from '../entities/user.entity';

export function toUserResponse(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phoneNumber: user.phoneNumber,
    role: user.role,
    operatorId: user.operatorId ?? null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
