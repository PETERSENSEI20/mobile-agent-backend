import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { compare, hash } from 'bcryptjs';
import request from 'supertest';
import { QueryFailedError } from 'typeorm';
import { AuthModule } from '../src/auth/auth.module';
import { UsersModule } from '../src/users/users.module';
import { User } from '../src/users/entities/user.entity';
import { Operator } from '../src/operators/entities/operator.entity';
import { configureApp } from '../src/setup';

describe('Users and authentication HTTP', () => {
  let app: INestApplication;
  let saved: User;
  let fixturePassword: string;
  const operatorId = '2401ecc5-0f49-422a-b960-3315594c5ce9';
  const creator = Object.assign(new User(), { id: '357eeb6c-4f53-4536-9756-117a9d29a51b', role: 'superAdmin' });
  const authorization = async () => `Bearer ${await app.get(JwtService).signAsync({ sub: creator.id })}`;
  const query = { addSelect: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), getOne: jest.fn(), andWhere: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), addOrderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), getMany: jest.fn() };
  const repository = {
    create: jest.fn((value: Partial<User>) => Object.assign(new User(), value)),
    save: jest.fn(async (value: User) => {
      saved = Object.assign(value, { createdAt: new Date(), updatedAt: new Date() });
      return saved;
    }),
    createQueryBuilder: jest.fn(() => query),
    findOneBy: jest.fn(),
    find: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  beforeAll(async () => {
    fixturePassword = await hash('123456', 4);
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({ JWT_SECRET: 'test-secret-with-at-least-32-characters' })] }),
        UsersModule, AuthModule,
      ],
    }).overrideProvider(getRepositoryToken(User)).useValue(repository)
      .overrideProvider(getRepositoryToken(Operator)).useValue({ findOneBy: jest.fn().mockResolvedValue({ id: operatorId, specificNumbers: ['99'] }) }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => app?.close());

  beforeEach(() => {
    saved = Object.assign(new User(), {
      id: 'c8fc3f5a-d073-4c7f-9648-1bb9b1bc15ce', name: 'Jane Doe',
      email: 'jane@example.com', phoneNumber: '990512555', countryNumberPrefix: '+243', role: 'user', operatorId,
      password: fixturePassword, createdAt: new Date(), updatedAt: new Date(),
    });
    query.getOne.mockReset().mockResolvedValue(saved);
    repository.findOneBy.mockReset().mockImplementation(async ({ id }) => id === creator.id ? creator : saved);
    repository.find.mockReset().mockResolvedValue([saved]);
    query.getMany.mockImplementation(async () => [saved]);
    repository.update.mockReset();
    repository.delete.mockReset();
    repository.save.mockReset().mockImplementation(async (value: User) => {
      saved = Object.assign(value, { createdAt: new Date(), updatedAt: new Date() });
      return saved;
    });
  });

  it('creates a user with a hashed password and excludes it from responses', async () => {
    const response = await request(app.getHttpServer()).post('/api/users').set('Authorization', await authorization()).send({
      name: ' Jane Doe ', email: ' JANE@example.com ', phoneNumber: '0990512555', role: 'user', operatorId,
    }).expect(201);
    expect(response.body).toMatchObject({ name: 'Jane Doe', email: 'jane@example.com', phoneNumber: '990512555', role: 'user' });
    expect(response.body).not.toHaveProperty('password');
    expect(saved.password).not.toBe('000000');
    expect(await compare('000000', saved.password)).toBe(true);
  });

  it.each(['JANE@example.com', '990512555'])('logs in using %s with a non-expiring JWT', async (identifier) => {
    query.getOne.mockResolvedValue(saved);
    const response = await request(app.getHttpServer()).post('/api/auth/login')
      .send({ identifier, password: '123456' }).expect(200);

    if (identifier.includes('@')) {
      expect(query.where).toHaveBeenLastCalledWith('user.email = :email', { email: identifier.toLowerCase() });
    } else {
      expect(query.where).toHaveBeenLastCalledWith('user.phoneNumber = :phoneNumber AND user.countryNumberPrefix = :countryNumberPrefix', {
        phoneNumber: identifier, countryNumberPrefix: '+243',
      });
    }
    expect(response.body.user).not.toHaveProperty('password');
    expect(JSON.stringify(response.body)).not.toContain(saved.password);
    const claims = await app.get(JwtService).verifyAsync(response.body.accessToken);
    expect(claims.sub).toBe(saved.id);
    expect(claims).not.toHaveProperty('exp');
    repository.findOneBy.mockResolvedValue(saved);
    const profile = await request(app.getHttpServer()).get('/api/auth/me')
      .set('Authorization', `Bearer ${response.body.accessToken}`).expect(200);
    expect(profile.body.id).toBe(saved.id);
    expect(profile.body).not.toHaveProperty('password');
  });

  it('rejects duplicate identities', async () => {
    repository.save.mockRejectedValueOnce(new QueryFailedError('INSERT', [], Object.assign(new Error('duplicate'), { code: '23505' })));
    await request(app.getHttpServer()).post('/api/users').set('Authorization', await authorization()).send({
      name: 'Jane', email: 'jane@example.com', phoneNumber: '990512555', role: 'user', operatorId,
    }).expect(409);
  });

  it('rejects wrong passwords and unknown users with the same message', async () => {
    query.getOne.mockResolvedValueOnce(saved).mockResolvedValueOnce(null);
    for (const password of ['999999', '123456']) {
      const response = await request(app.getHttpServer()).post('/api/auth/login')
        .send({ identifier: 'jane@example.com', password }).expect(401);
      expect(response.body.message).toBe('Invalid credentials');
    }
  });

  it('rejects invalid bodies, unauthenticated creation, and creation-time password overrides', async () => {
    const user = { name: 'Jane', email: 'jane@example.com', phoneNumber: '990512555', role: 'user', operatorId };
    await request(app.getHttpServer()).post('/api/users').send(user).expect(401);
    for (const body of [{ ...user, email: 'invalid' }, { ...user, phoneNumber: ' ' }, { ...user, password: '123456' }]) {
      await request(app.getHttpServer()).post('/api/users').set('Authorization', await authorization()).send(body).expect(400);
    }
    await request(app.getHttpServer()).post('/api/auth/login').send({ password: '123456' }).expect(400);
  });

  it('rejects missing, invalid, expired, and wrong-algorithm tokens and deleted users', async () => {
    const jwt = app.get(JwtService);
    const expired = await jwt.signAsync({ sub: saved.id }, { expiresIn: -1 });
    const wrongAlgorithm = await jwt.signAsync({ sub: saved.id }, { algorithm: 'HS384' });
    await request(app.getHttpServer()).get('/api/auth/me').expect(401);
    for (const token of ['invalid-token', expired, wrongAlgorithm]) {
      await request(app.getHttpServer()).get('/api/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
    }
    repository.findOneBy.mockResolvedValueOnce(null);
    const token = await jwt.signAsync({ sub: saved.id });
    await request(app.getHttpServer()).get('/api/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
  });

  it('gets users by role, edits with password hashing, and deletes with authentication', async () => {
    repository.findOneBy.mockResolvedValue(saved);
    repository.find.mockResolvedValue([saved]);
    const token = await app.get(JwtService).signAsync({ sub: saved.id });
    const authorization = `Bearer ${token}`;
    await request(app.getHttpServer()).get('/api/users').expect(401);
    const list = await request(app.getHttpServer()).get('/api/users?role=user')
      .set('Authorization', authorization).expect(200);
    expect(query.andWhere).toHaveBeenCalledWith('user.id = :self', { self: saved.id });
    expect(list.body[0]).not.toHaveProperty('password');
    await request(app.getHttpServer()).get('/api/users?role=invalid').set('Authorization', authorization).expect(400);
    const detail = await request(app.getHttpServer()).get(`/api/users/${saved.id}`)
      .set('Authorization', authorization).expect(200);
    expect(detail.body.id).toBe(saved.id);
    repository.update.mockImplementationOnce(async (_id, changes) => {
      // TypeORM ignores undefined fields rather than clearing existing values.
      Object.assign(saved, Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)));
      return { affected: 1 };
    });
    const edited = await request(app.getHttpServer()).patch(`/api/users/${saved.id}`)
      .set('Authorization', authorization).send({ name: 'Updated', password: '654321' }).expect(200);
    expect(edited.body).toMatchObject({ name: 'Updated', role: 'user' });
    expect(edited.body).not.toHaveProperty('password');
    expect(await compare('654321', saved.password)).toBe(true);
    repository.delete.mockResolvedValueOnce({ affected: 1 }).mockResolvedValueOnce({ affected: 0 });
    const deleted = await request(app.getHttpServer()).delete(`/api/users/${saved.id}`)
      .set('Authorization', authorization).expect(204);
    expect(deleted.text).toBe('');
    await request(app.getHttpServer()).delete(`/api/users/${saved.id}`)
      .set('Authorization', authorization).expect(404);
  });
});
