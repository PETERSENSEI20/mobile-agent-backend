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
import { DEFAULT_COUNTRY_NUMBER_PREFIX, DEFAULT_USER_PASSWORD, USER_PASSWORD_PATTERN } from '../common/constants/credentials';
import { normalizePhoneNumber } from './utils/phone-number';
import { ListUsersDto } from './dto/list-users.dto';
import { operatorFilter, userFilter, pageFilters } from '../common/database/list-filters';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Operator) private readonly operators: Repository<Operator>,
  ) {}

  async create(dto: CreateUserDto, actor: User) {
    const role = dto.role;
    const operatorId = dto.operatorId ?? null;
    const countryNumberPrefix = dto.countryNumberPrefix ?? DEFAULT_COUNTRY_NUMBER_PREFIX;
    const phoneNumber = normalizePhoneNumber(dto.phoneNumber, countryNumberPrefix);

    this.assertCanCreate(actor, role, operatorId);
    await this.validateMembership(role, operatorId, phoneNumber);

    const user = this.users.create({
      id: randomUUID(),
      name: dto.name.trim(),
      createdById: actor.id,
      email: dto.email?.trim().toLowerCase() ?? null,
      phoneNumber,
      countryNumberPrefix,
      password: await hash(DEFAULT_USER_PASSWORD, 12),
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

      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23514') {
        throw new BadRequestException('Phone number must match the operator specific numbers');
      }

      throw error;
    }
  }

  async findForLogin(
    identifier: string,
    countryNumberPrefix = DEFAULT_COUNTRY_NUMBER_PREFIX,
  ): Promise<User | null> {
    const value = identifier.trim();
    const query = this.users.createQueryBuilder('user').addSelect('user.password');

    if (value.includes('@')) {
      return query.where('user.email = :email', { email: value.toLowerCase() }).getOne();
    }

    let phoneNumber: string;

    try {
      phoneNumber = normalizePhoneNumber(value, countryNumberPrefix);
    } catch (error) {
      if (error instanceof BadRequestException) {
        return null;
      }

      throw error;
    }

    return query.where('user.phoneNumber = :phoneNumber AND user.countryNumberPrefix = :countryNumberPrefix', {
      phoneNumber,
      countryNumberPrefix,
    }).getOne();
  }

  findById(id: string): Promise<User | null> {
    return this.users.findOneBy({ id });
  }

  async findAll(filters: ListUsersDto, actor: User) {
    operatorFilter(actor, filters.operatorId);
    if (actor.role !== UserRole.Agent) {
      userFilter(actor, filters.userId);
    }

    const query = this.users.createQueryBuilder('user');

    if (actor.role === UserRole.Admin) {
      if (!actor.operatorId) throw new ForbiddenException();
      query.andWhere('user.operatorId = :scope', { scope: actor.operatorId });
    } else if (actor.role === UserRole.Agent) {
      if (!actor.operatorId) {
        throw new ForbiddenException('An operator membership is required');
      }

      query.andWhere('(user.id = :self OR (user.role = :clientRole AND user.operatorId = :agentOperator))', {
        self: actor.id,
        clientRole: UserRole.User,
        agentOperator: actor.operatorId,
      });
    } else if (actor.role !== UserRole.SuperAdmin) {
      query.andWhere('user.id = :self', { self: actor.id });
    }

    if (filters.operatorId) query.andWhere('user.operatorId = :operatorId', { operatorId: filters.operatorId });
    if (filters.userId) query.andWhere('user.id = :userId', { userId: filters.userId });
    if (filters.role) query.andWhere('user.role = :role', { role: filters.role });
    if (filters.search) {
      query.andWhere('(user.name ILIKE :search OR user.phoneNumber ILIKE :search OR user.email ILIKE :search)', { search: `%${filters.search}%` });
    }

    return (await pageFilters(query, 'user', filters).getMany()).map(toUserResponse);
  }

  async findOne(id: string, actor: User) {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException('User not found');
    const isOperatorClient = actor.role === UserRole.Agent
      && user.role === UserRole.User
      && Boolean(actor.operatorId)
      && user.operatorId === actor.operatorId;

    if (!isOperatorClient) {
      this.assertCanAccess(actor, user);
    }
    return toUserResponse(user);
  }

  async update(id: string, dto: UpdateUserDto, actor: User) {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException('User not found');
    this.assertCanAccess(actor, user);
    const role = dto.role ?? user.role;
    const operatorId = dto.operatorId === undefined ? (user.operatorId ?? null) : dto.operatorId;

    if (dto.role !== undefined && dto.role !== user.role) {
      this.assertCanCreate(actor, role, operatorId);
    }

    if (actor.role === UserRole.Admin) {
      if (role === UserRole.SuperAdmin || operatorId !== actor.operatorId) {
        throw new ForbiddenException('Admins cannot change operator membership or assign superAdmin');
      }
    } else if (actor.role !== UserRole.SuperAdmin && (dto.role !== undefined || dto.operatorId !== undefined)) {
      throw new ForbiddenException('Only superAdmin or an operator admin can change roles and membership');
    }
    const countryNumberPrefix = dto.countryNumberPrefix ?? user.countryNumberPrefix;
    const phoneNumber = dto.phoneNumber === undefined
      ? user.phoneNumber
      : normalizePhoneNumber(dto.phoneNumber, countryNumberPrefix);

    await this.validateMembership(role, operatorId, phoneNumber);

    const changes = { ...dto };

    if (dto.password !== undefined) {
      if (!USER_PASSWORD_PATTERN.test(dto.password)) {
        throw new BadRequestException('password must contain exactly 6 digits');
      }

      changes.password = await hash(dto.password, 12);
    }

    if (dto.email !== undefined) {
      changes.email = dto.email?.trim().toLowerCase() ?? null;
    }

    if (dto.phoneNumber !== undefined) {
      changes.phoneNumber = phoneNumber;
    }

    try {
      if (Object.values(changes).some((value) => value !== undefined)) {
        const result = await this.users.update(id, changes);
        if (!result.affected) throw new NotFoundException('User not found');
      }
      return await this.findOne(id, actor);
    } catch (error) {
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException('Email or phone number already in use');
      }
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23503') {
        throw new ConflictException('User membership conflicts with an existing wallet profile or operator reference');
      }

      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23514') {
        const constraint = (error.driverError as { constraint?: string }).constraint;

        if (constraint === 'CHK_users_operator_phone' || constraint === 'CHK_users_phone_format') {
          throw new BadRequestException('Phone number must match the operator specific numbers');
        }

        throw new ConflictException('Cannot change role or operator while a wallet profile exists');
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
        throw new ConflictException('Users with wallet profiles or recorded operations cannot be deleted');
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

  private assertCanCreate(actor: User, role: UserRole, operatorId: string | null): void {
    if (!Object.values(UserRole).includes(role)) {
      throw new BadRequestException('A valid role is required');
    }

    if (actor.role === UserRole.SuperAdmin) {
      return;
    }

    if (!operatorId || actor.operatorId !== operatorId) {
      throw new ForbiddenException('You can only create users for your own operator');
    }

    if (actor.role === UserRole.Admin && [UserRole.Admin, UserRole.Agent].includes(role)) {
      return;
    }

    if (actor.role === UserRole.Agent && role === UserRole.User) {
      return;
    }

    throw new ForbiddenException('Admins create admins/agents; agents create clients; superAdmin can create any role');
  }

  private async validateMembership(
    role: UserRole,
    operatorId: string | null,
    phoneNumber: string,
  ): Promise<void> {
    if (role !== UserRole.SuperAdmin && !operatorId) {
      throw new BadRequestException('operatorId is required for every non-superAdmin user');
    }

    if (!operatorId) {
      return;
    }

    const operator = await this.operators.findOneBy({ id: operatorId });

    if (!operator) {
      throw new NotFoundException('Operator not found');
    }

    if (role !== UserRole.SuperAdmin && !operator.specificNumbers.includes(phoneNumber.slice(0, 2))) {
      throw new BadRequestException('Phone number must start with one of the operator specific numbers');
    }
  }
}
