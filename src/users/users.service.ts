import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { QueryFailedError, Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { toUserResponse } from './dto/user-response.dto';
import { UserRole } from './enums/user-role.enum';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  async create(dto: CreateUserDto) {
    if (Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new BadRequestException('Password must not exceed 72 UTF-8 bytes');
    }
    const user = this.users.create({
      ...dto,
      id: randomUUID(),
      email: dto.email.trim().toLowerCase(),
      phoneNumber: dto.phoneNumber.trim(),
      password: await hash(dto.password, 12),
      role: UserRole.User,
    });
    try {
      return toUserResponse(await this.users.save(user));
    } catch (error) {
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException('Email or phone number already in use');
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

  async findAll(role?: UserRole) {
    const users = await this.users.find({
      where: role ? { role } : {},
      order: { createdAt: 'DESC', id: 'ASC' },
    });
    return users.map(toUserResponse);
  }

  async findOne(id: string) {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException('User not found');
    return toUserResponse(user);
  }

  async update(id: string, dto: UpdateUserDto) {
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
      return await this.findOne(id);
    } catch (error) {
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
        throw new ConflictException('Email or phone number already in use');
      }
      throw error;
    }
  }

  async remove(id: string): Promise<void> {
    const result = await this.users.delete(id);
    if (!result.affected) throw new NotFoundException('User not found');
  }
}
