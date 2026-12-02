import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { QueryFailedError, Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { toUserResponse } from './dto/user-response.dto';
import { UserRole } from './enums/user-role.enum';
import { UpdateUserDto } from './dto/update-user.dto';
import { Operator } from '../operators/entities/operator.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Operator) private readonly operators: Repository<Operator>,
  ) {}

  async create(dto: CreateUserDto, actor?: User) {
    const role = dto.role ?? UserRole.User;
    let operatorId = dto.operatorId ?? null;
    if (actor?.role === UserRole.SuperAdmin) {
      // SuperAdmins must explicitly select an operator for admins and agents.
    } else if (actor?.role === UserRole.Admin) {
      if (!actor.operatorId || role === UserRole.SuperAdmin || (operatorId && operatorId !== actor.operatorId)) {
        throw new ForbiddenException('Admins can only create users for their own operator');
      }
      operatorId = actor.operatorId;
    } else if (role !== UserRole.User || dto.operatorId !== undefined) {
      throw new ForbiddenException('Only superAdmin or an operator admin can create linked or privileged users');
    }
    await this.validateMembership(role, operatorId);
    if (Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new BadRequestException('Password must not exceed 72 UTF-8 bytes');
    }
    const user = this.users.create({
      ...dto,
      id: randomUUID(),
      email: dto.email.trim().toLowerCase(),
      phoneNumber: dto.phoneNumber.trim(),
      password: await hash(dto.password, 12),
      role,
      operatorId,
    });
    try {
      return toUserResponse(await this.users.save(user));
    } catch (error) {
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException('Email or phone number already in use');
      }
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23503') {
        throw new BadRequestException('Operator no longer exists');
      }
      throw error;
    }
  }

  findForLogin(identifier: string): Promise<User | null> {
    const value = identifier.trim();
    const query = this.users.createQueryBuilder('user').addSelect('user.password');
    return query.where('user.email = :email OR user.phoneNumber = :phone', {
      email: value.toLowerCase(), phone: value,
    }).getOne();
  }

  findById(id: string): Promise<User | null> {
    return this.users.findOneBy({ id });
  }

  async findAll(role: UserRole | undefined, actor: User) {
    const scope = actor.role === UserRole.SuperAdmin ? {}
      : actor.role === UserRole.Admin && actor.operatorId ? { operatorId: actor.operatorId }
      : { id: actor.id };
    const users = await this.users.find({
      where: { ...scope, ...(role ? { role } : {}) },
      order: { createdAt: 'DESC', id: 'ASC' },
    });
    return users.map(toUserResponse);
  }

  async findOne(id: string, actor: User) {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException('User not found');
    this.assertCanAccess(actor, user);
    return toUserResponse(user);
  }

  async update(id: string, dto: UpdateUserDto, actor: User) {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException('User not found');
    this.assertCanAccess(actor, user);
    const role = dto.role ?? user.role;
    const operatorId = dto.operatorId === undefined ? (user.operatorId ?? null) : dto.operatorId;
    if (actor.role === UserRole.Admin) {
      if (role === UserRole.SuperAdmin || operatorId !== actor.operatorId) {
        throw new ForbiddenException('Admins cannot change operator membership or assign superAdmin');
      }
    } else if (actor.role !== UserRole.SuperAdmin && (dto.role !== undefined || dto.operatorId !== undefined)) {
      throw new ForbiddenException('Only superAdmin or an operator admin can change roles and membership');
    }
    await this.validateMembership(role, operatorId);
    const changes = { ...dto };
    if (dto.password !== undefined) {
      if (Buffer.byteLength(dto.password, 'utf8') > 72) {
        throw new BadRequestException('Password must not exceed 72 UTF-8 bytes');
      }
      changes.password = await hash(dto.password, 12);
    }
    if (dto.email !== undefined) changes.email = dto.email.trim().toLowerCase();
    if (dto.phoneNumber !== undefined) changes.phoneNumber = dto.phoneNumber.trim();
    try {
      if (Object.keys(changes).length) {
        const result = await this.users.update(id, changes);
        if (!result.affected) throw new NotFoundException('User not found');
      }
      return await this.findOne(id, actor);
    } catch (error) {
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException('Email or phone number already in use');
      }
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23503') {
        throw new BadRequestException('Operator no longer exists');
      }
      throw error;
    }
  }

  async remove(id: string, actor: User): Promise<void> {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException('User not found');
    this.assertCanAccess(actor, user);
    try {
      const result = await this.users.delete(id);

      if (!result.affected) {
        throw new NotFoundException('User not found');
      }
    } catch (error) {
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23503') {
        throw new ConflictException('Users referenced by recorded operations cannot be deleted');
      }

      throw error;
    }
  }

  private assertCanAccess(actor: User, user: User): void {
    if (actor.role === UserRole.SuperAdmin) return;
    if (actor.role === UserRole.Admin && actor.operatorId && user.operatorId === actor.operatorId && user.role !== UserRole.SuperAdmin) return;
    if (actor.role !== UserRole.Admin && actor.id === user.id) return;
    throw new ForbiddenException('You cannot access this user');
  }

  private async validateMembership(role: UserRole, operatorId: string | null): Promise<void> {
    if ((role === UserRole.Admin || role === UserRole.Agent) && !operatorId) {
      throw new BadRequestException('An operatorId is required for admins and agents');
    }
    if (operatorId && !(await this.operators.existsBy({ id: operatorId }))) {
      throw new NotFoundException('Operator not found');
    }
  }
}
