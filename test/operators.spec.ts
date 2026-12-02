import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { compare } from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { QueryFailedError } from 'typeorm';
import { OperatorsModule } from '../src/operators/operators.module';
import { Operator } from '../src/operators/entities/operator.entity';
import { User } from '../src/users/entities/user.entity';
import { UserRole } from '../src/users/enums/user-role.enum';
import { configureApp } from '../src/setup';

describe('Operator permissions and membership', () => {
  let app: INestApplication;
  const operatorId = randomUUID();
  const otherId = randomUUID();
  let actor: User;
  let target: User;
  let storedOperator: Operator;
  const builder = {
    leftJoinAndSelect: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(), addOrderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), getMany: jest.fn().mockResolvedValue([]),
  };

  const users = {
    createQueryBuilder: jest.fn(() => builder),
    findOneBy: jest.fn(), find: jest.fn(),
    create: jest.fn((value) => Object.assign(new User(), value)),
    save: jest.fn(async (value) => value), update: jest.fn(), delete: jest.fn(),
  };
  const operators = {
    createQueryBuilder: jest.fn(() => builder),
    manager: { transaction: jest.fn() },
    existsBy: jest.fn(),
    findOneBy: jest.fn(),
    create: jest.fn((value) => Object.assign(new Operator(), value)),
    save: jest.fn(), find: jest.fn(), findOne: jest.fn(), update: jest.fn(), delete: jest.fn(),
  };
  const token = () => app.get(JwtService).signAsync({ sub: actor.id });

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => ({ JWT_SECRET: '12345678' })] }),
      OperatorsModule,
    ] }).overrideProvider(getRepositoryToken(User)).useValue(users)
      .overrideProvider(getRepositoryToken(Operator)).useValue(operators).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => app?.close());
  beforeEach(() => {
    jest.clearAllMocks();
    actor = Object.assign(new User(), { id: randomUUID(), role: UserRole.SuperAdmin, operatorId: null });
    target = Object.assign(new User(), { id: randomUUID(), role: UserRole.Agent, operatorId, name: 'Agent', phoneNumber: '990512555', countryNumberPrefix: '+243' });
    users.findOneBy.mockImplementation(async ({ id }) => id === actor.id ? actor : id === target.id ? target : null);
    users.find.mockResolvedValue([target]);
    users.update.mockImplementation(async (_id, changes) => { Object.assign(target, changes); return { affected: 1 }; });
    users.delete.mockResolvedValue({ affected: 1 });
    operators.existsBy.mockImplementation(async ({ id }) => [operatorId, otherId].includes(id));
    operators.findOneBy.mockImplementation(async ({ id }) => [operatorId, otherId].includes(id) ? { id, specificNumbers: ['99'] } : null);
    operators.manager.transaction.mockImplementation(async (work) => work({ getRepository: () => operators }));
    operators.save.mockImplementation(async (value) => { storedOperator = value; return value; });
    operators.findOne.mockImplementation(async () => storedOperator);
    operators.find.mockResolvedValue([]);
    operators.update.mockImplementation(async (_id, changes) => { Object.assign(storedOperator, changes); return { affected: 1 }; });
    operators.delete.mockResolvedValue({ affected: 1 });
  });

  it('restricts operator writes to superAdmin and rounds cash and balances', async () => {
    const body = { name: 'Airtel', country: 'DRC', specificNumbers: ['99', '97', '98'],
      realInitialCash: { cashInUsd: 1.005, cashInCdf: 123.456 },
      electronicInitialBalance: { balanceInUsd: 2.675, balanceInCdf: 200.999 } };
    await request(app.getHttpServer()).post('/api/operators').send(body).expect(401);
    for (const role of [UserRole.Admin, UserRole.Agent, UserRole.User]) {
      actor.role = role; actor.operatorId = operatorId;
      const authorization = `Bearer ${await token()}`;
      await request(app.getHttpServer()).post('/api/operators').set('Authorization', authorization).send(body).expect(403);
      await request(app.getHttpServer()).patch(`/api/operators/${operatorId}`).set('Authorization', authorization).send({ name: 'Changed' }).expect(403);
      await request(app.getHttpServer()).delete(`/api/operators/${operatorId}`).set('Authorization', authorization).expect(403);
    }
    actor.role = UserRole.SuperAdmin;
    const authorization = `Bearer ${await token()}`;
    const created = await request(app.getHttpServer()).post('/api/operators').set('Authorization', authorization).send(body).expect(201);
    expect(created.body.realInitialCash).toEqual({ cashInUsd: 1.01, cashInCdf: 123.46 });
    expect(created.body.realActualCash).toEqual(created.body.realInitialCash);
    expect(created.body.electronicActualBalance).toEqual({ balanceInUsd: 2.68, balanceInCdf: 201 });
    expect(created.body).not.toHaveProperty('transactions');
    storedOperator.users = [Object.assign(target, { password: 'secret-hash' })];
    const detail = await request(app.getHttpServer()).get(`/api/operators/${storedOperator.id}`).set('Authorization', authorization).expect(200);
    expect(detail.body.users[0]).not.toHaveProperty('password');
    await request(app.getHttpServer()).patch(`/api/operators/${storedOperator.id}`).set('Authorization', authorization)
      .send({ realActualCash: { cashInUsd: 1, cashInCdf: 1 } }).expect(400);
    await request(app.getHttpServer()).patch(`/api/operators/${storedOperator.id}`).set('Authorization', authorization)
      .send({ realInitialCash: { cashInUsd: 1, cashInCdf: 1 } }).expect(409);
    for (const invalid of [{ specificNumbers: ['9'] }, { specificNumbers: ['99', '99'] }, { realInitialCash: [] }]) {
      await request(app.getHttpServer()).post('/api/operators').set('Authorization', authorization).send({ ...body, ...invalid }).expect(400);
    }
    operators.delete.mockRejectedValueOnce(new QueryFailedError('DELETE', [], Object.assign(new Error('foreign key'), { code: '23503' })));
    await request(app.getHttpServer()).delete(`/api/operators/${storedOperator.id}`).set('Authorization', authorization).expect(409);
    await request(app.getHttpServer()).delete(`/api/operators/${storedOperator.id}`).set('Authorization', authorization).expect(204);
  });

  it('requires explicit superAdmin membership and scopes admin/agent creation to the creator operator', async () => {
    const body = { name: 'New user', email: 'new@example.com', phoneNumber: '0990512555' };
    for (const role of [UserRole.Admin, UserRole.Agent]) {
      await request(app.getHttpServer()).post('/api/users').send({ ...body, role, operatorId }).expect(401);
      const superToken = `Bearer ${await token()}`;
      await request(app.getHttpServer()).post('/api/users').set('Authorization', superToken).send({ ...body, role }).expect(400);
      const created = await request(app.getHttpServer()).post('/api/users').set('Authorization', superToken).send({ ...body, role, operatorId }).expect(201);
      expect(created.body).toMatchObject({ role, operatorId });
      expect(created.body).not.toHaveProperty('password');
    }
    expect(await compare('000000', users.save.mock.calls.at(-1)![0].password)).toBe(true);
    await request(app.getHttpServer()).post('/api/users').set('Authorization', `Bearer ${await token()}`)
      .send({ ...body, role: 'admin', operatorId: randomUUID() }).expect(404);
    actor.role = UserRole.Admin; actor.operatorId = operatorId;
    const authorization = `Bearer ${await token()}`;
    for (const role of [UserRole.Admin, UserRole.Agent]) {
      const created = await request(app.getHttpServer()).post('/api/users').set('Authorization', authorization).send({ ...body, role, operatorId }).expect(201);
      expect(created.body.operatorId).toBe(operatorId);
      await request(app.getHttpServer()).post('/api/users').set('Authorization', authorization).send({ ...body, role, operatorId: otherId }).expect(403);
    }
    await request(app.getHttpServer()).post('/api/users').set('Authorization', authorization).send({ ...body, role: 'superAdmin', operatorId }).expect(403);
    actor.role = UserRole.Agent;
    await request(app.getHttpServer()).post('/api/users').set('Authorization', `Bearer ${await token()}`).send({ ...body, role: 'agent', operatorId }).expect(403);
  });

  it('blocks role escalation and cross-operator reads, edits, and deletes', async () => {
    actor.role = UserRole.Admin; actor.operatorId = operatorId;
    const authorization = `Bearer ${await token()}`;
    await request(app.getHttpServer()).get('/api/operators').set('Authorization', authorization).expect(200);
    expect(builder.andWhere).toHaveBeenCalledWith('operator.id = :scope', { scope: operatorId });
    await request(app.getHttpServer()).get(`/api/operators/${otherId}`).set('Authorization', authorization).expect(403);
    await request(app.getHttpServer()).get('/api/users?role=agent').set('Authorization', authorization).expect(200);
    expect(builder.andWhere).toHaveBeenCalledWith('user.operatorId = :scope', { scope: operatorId });
    await request(app.getHttpServer()).patch(`/api/users/${target.id}`).set('Authorization', authorization).send({ role: 'superAdmin' }).expect(403);
    await request(app.getHttpServer()).patch(`/api/users/${target.id}`).set('Authorization', authorization).send({ operatorId: otherId }).expect(403);
    target.operatorId = otherId;
    await request(app.getHttpServer()).get(`/api/users/${target.id}`).set('Authorization', authorization).expect(403);
    await request(app.getHttpServer()).patch(`/api/users/${target.id}`).set('Authorization', authorization).send({ password: '999999' }).expect(403);
    await request(app.getHttpServer()).delete(`/api/users/${target.id}`).set('Authorization', authorization).expect(403);
    actor.role = UserRole.User;
    await request(app.getHttpServer()).patch(`/api/users/${actor.id}`).set('Authorization', authorization).send({ role: 'admin', operatorId }).expect(403);
    actor.role = UserRole.SuperAdmin;
    await request(app.getHttpServer()).patch(`/api/users/${target.id}`).set('Authorization', authorization).send({ operatorId: null }).expect(400);
    expect(users.update).not.toHaveBeenCalled();
    expect(users.delete).not.toHaveBeenCalled();
  });
});
