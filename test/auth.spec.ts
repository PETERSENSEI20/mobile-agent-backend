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
  const query = { addSelect: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), getOne: jest.fn() };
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
    fixturePassword = await hash('test-password', 4);
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({ JWT_SECRET: 'test-secret-with-at-least-32-characters' })] }),
        UsersModule, AuthModule,
      ],
    }).overrideProvider(getRepositoryToken(User)).useValue(repository)
      .overrideProvider(getRepositoryToken(Operator)).useValue({ existsBy: jest.fn().mockResolvedValue(true) }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => app?.close());

  beforeEach(() => {
    saved = Object.assign(new User(), {
      id: 'c8fc3f5a-d073-4c7f-9648-1bb9b1bc15ce', name: 'Jane Doe',
      email: 'jane@example.com', phoneNumber: 'arbitrary phone', role: 'user',
      password: fixturePassword, createdAt: new Date(), updatedAt: new Date(),
    });
    query.getOne.mockReset().mockResolvedValue(saved);
    repository.findOneBy.mockReset().mockResolvedValue(saved);
    repository.find.mockReset().mockResolvedValue([saved]);
    repository.update.mockReset();
    repository.delete.mockReset();
    repository.save.mockReset().mockImplementation(async (value: User) => {
      saved = Object.assign(value, { createdAt: new Date(), updatedAt: new Date() });
      return saved;
    });
  });

  it('creates a user with a hashed password and excludes it from responses', async () => {
    const response = await request(app.getHttpServer()).post('/api/users').send({
      name: ' Jane Doe ', email: ' JANE@example.com ', phoneNumber: ' arbitrary phone ', password: 'test-password',
    }).expect(201);
    expect(response.body).toMatchObject({ name: 'Jane Doe', email: 'jane@example.com', phoneNumber: 'arbitrary phone', role: 'user' });
    expect(response.body).not.toHaveProperty('password');
    expect(saved.password).not.toBe('test-password');
    expect(await compare('test-password', saved.password)).toBe(true);
  });

  it.each(['JANE@example.com', 'arbitrary phone'])('logs in using %s with a non-expiring JWT', async (identifier) => {
    query.getOne.mockResolvedValue(saved);
    const response = await request(app.getHttpServer()).post('/api/auth/login')
      .send({ identifier, password: 'test-password' }).expect(200);
    expect(query.where).toHaveBeenLastCalledWith('user.email = :email OR user.phoneNumber = :phone', {
      email: identifier.toLowerCase(), phone: identifier,
    });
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
    await request(app.getHttpServer()).post('/api/users').send({
      name: 'Jane', email: 'jane@example.com', phoneNumber: 'phone', password: 'test-password',
    }).expect(409);
  });

  it('rejects wrong passwords and unknown users with the same message', async () => {
    query.getOne.mockResolvedValueOnce(saved).mockResolvedValueOnce(null);
    for (const password of ['wrong-password', 'test-password']) {
      const response = await request(app.getHttpServer()).post('/api/auth/login')
        .send({ identifier: 'jane@example.com', password }).expect(401);
      expect(response.body.message).toBe('Invalid credentials');
    }
  });

  it('rejects invalid bodies, role escalation, and oversized UTF-8 passwords', async () => {
    const user = { name: 'Jane', email: 'jane@example.com', phoneNumber: 'phone', password: 'test-password' };
    await request(app.getHttpServer()).post('/api/users').send({ ...user, role: 'superAdmin' }).expect(403);
    for (const body of [{ ...user, email: 'invalid' }, { ...user, phoneNumber: ' ' }, { ...user, password: 'short' }, { ...user, password: '😀'.repeat(20) }]) {
      await request(app.getHttpServer()).post('/api/users').send(body).expect(400);
    }
    await request(app.getHttpServer()).post('/api/auth/login').send({ password: 'test-password' }).expect(400);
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
    expect(repository.find).toHaveBeenCalledWith(expect.objectContaining({ where: { role: 'user', id: saved.id } }));
    expect(list.body[0]).not.toHaveProperty('password');
    await request(app.getHttpServer()).get('/api/users?role=invalid').set('Authorization', authorization).expect(400);
    const detail = await request(app.getHttpServer()).get(`/api/users/${saved.id}`)
      .set('Authorization', authorization).expect(200);
    expect(detail.body.id).toBe(saved.id);
    repository.update.mockImplementationOnce(async (_id, changes) => {
      Object.assign(saved, changes);
      return { affected: 1 };
    });
    const edited = await request(app.getHttpServer()).patch(`/api/users/${saved.id}`)
      .set('Authorization', authorization).send({ name: 'Updated', password: 'new-password' }).expect(200);
    expect(edited.body).toMatchObject({ name: 'Updated', role: 'user' });
    expect(edited.body).not.toHaveProperty('password');
    expect(await compare('new-password', saved.password)).toBe(true);
    repository.delete.mockResolvedValueOnce({ affected: 1 }).mockResolvedValueOnce({ affected: 0 });
    const deleted = await request(app.getHttpServer()).delete(`/api/users/${saved.id}`)
      .set('Authorization', authorization).expect(204);
    expect(deleted.text).toBe('');
    await request(app.getHttpServer()).delete(`/api/users/${saved.id}`)
      .set('Authorization', authorization).expect(404);
  });
});
