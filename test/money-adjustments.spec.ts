import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

import { MoneyAdjustment } from '../src/operations/money-adjustments/entities/money-adjustment.entity';
import { OperationsModule } from '../src/operations/operations.module';
import { Transaction } from '../src/operations/transactions/entities/transaction.entity';
import { Operator } from '../src/operators/entities/operator.entity';
import { OperatorsModule } from '../src/operators/operators.module';
import { User } from '../src/users/entities/user.entity';
import { UserRole } from '../src/users/enums/user-role.enum';
import { configureApp } from '../src/setup';

describe('Initial amounts and money adjustments', () => {
  let app: INestApplication;
  let actor: User;
  let operator: Operator;
  let records: MoneyAdjustment[];

  const operatorId = randomUUID();
  const copyOperator = () => Object.assign(new Operator(), operator);

  const operators = {
    manager: { transaction: jest.fn() },
    create: jest.fn((value) => Object.assign(new Operator(), value)),
    save: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
  };

  const listBuilder = {
    leftJoinAndSelect: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(), addOrderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(), skip: jest.fn().mockReturnThis(), getMany: jest.fn(),
  };

  const adjustments = {
    createQueryBuilder: jest.fn(() => listBuilder),
    manager: { transaction: jest.fn() },
    create: jest.fn((value) => Object.assign(new MoneyAdjustment(), value)),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
  };

  const users = { findOneBy: jest.fn() };

  const authorization = async () => `Bearer ${await app.get(JwtService).signAsync({ sub: actor.id })}`;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_SECRET: '12345678' })],
        }),
        OperatorsModule,
        OperationsModule,
      ],
    })
      .overrideProvider(getRepositoryToken(User)).useValue(users)
      .overrideProvider(getRepositoryToken(Operator)).useValue(operators)
      .overrideProvider(getRepositoryToken(MoneyAdjustment)).useValue(adjustments)
      .overrideProvider(getRepositoryToken(Transaction)).useValue({})
      .compile();

    app = module.createNestApplication();
    app.useLogger(false);
    configureApp(app);
    await app.init();
  });

  afterAll(async () => app?.close());

  beforeEach(() => {
    jest.clearAllMocks();

    actor = Object.assign(new User(), {
      id: randomUUID(),
      role: UserRole.Admin,
      operatorId,
      name: 'Operator Admin',
      email: 'admin@example.com',
      password: 'never-return-this-hash',
    });

    operator = Object.assign(new Operator(), {
      id: operatorId,
      name: 'Airtel',
      country: 'DRC',
      specificNumbers: ['99'],
      realInitialCashInUsd: 10,
      realInitialCashInCdf: 100,
      realActualCashInUsd: 10,
      realActualCashInCdf: 100,
      electronicInitialBalanceInUsd: 5,
      electronicInitialBalanceInCdf: 20,
      electronicActualBalanceInUsd: 5,
      electronicActualBalanceInCdf: 20,
    });

    records = [];
    listBuilder.getMany.mockImplementation(async () => records);
    users.findOneBy.mockResolvedValue(actor);
    operators.findOne.mockImplementation(async () => copyOperator());
    operators.save.mockImplementation(async (value) => {
      operator = Object.assign(new Operator(), value);
      return copyOperator();
    });

    operators.update.mockImplementation(async (_id, changes) => {
      Object.assign(operator, changes);
      return { affected: 1 };
    });

    adjustments.save.mockImplementation(async (value) => {
      records.push(value);
      return value;
    });

    adjustments.find.mockImplementation(async () => records);
    adjustments.findOne.mockImplementation(async () => records[0] ?? null);

    const transaction = async (work: (manager: unknown) => Promise<unknown>) => {
      const previousOperator = copyOperator();
      const previousRecords = [...records];

      try {
        return await work({
          getRepository: (entity: unknown) => entity === Operator ? operators : adjustments,
        });
      } catch (error) {
        operator = previousOperator;
        records = previousRecords;
        throw error;
      }
    };

    operators.manager.transaction.mockImplementation(transaction);
    adjustments.manager.transaction.mockImplementation(transaction);
  });

  it('keeps omitted initial amounts unset and lets an own-operator admin set each group once, including zero', async () => {
    actor.role = UserRole.SuperAdmin;

    const created = await request(app.getHttpServer()).post('/api/operators')
      .set('Authorization', await authorization())
      .send({ name: 'New Operator', country: 'DRC', specificNumbers: ['85'] })
      .expect(201);

    expect(created.body.realInitialCash).toBeNull();
    expect(created.body.electronicInitialBalance).toBeNull();
    expect(created.body.realActualCash).toEqual({ cashInUsd: 0, cashInCdf: 0 });

    actor.role = UserRole.Admin;
    actor.operatorId = operator.id;

    const initialized = await request(app.getHttpServer()).patch(`/api/operators/${operator.id}`)
      .set('Authorization', await authorization())
      .send({ realInitialCash: { cashInUsd: 0, cashInCdf: 1.005 } })
      .expect(200);

    expect(initialized.body.realActualCash).toEqual({ cashInUsd: 0, cashInCdf: 1.01 });
    expect(initialized.body.realInitialCash).toEqual(initialized.body.realActualCash);
    expect(operators.findOne).toHaveBeenCalledWith(expect.objectContaining({ lock: { mode: 'pessimistic_write' } }));

    await request(app.getHttpServer()).patch(`/api/operators/${operator.id}`)
      .set('Authorization', await authorization())
      .send({ realInitialCash: { cashInUsd: 10, cashInCdf: 20 } }).expect(409);

    const balance = await request(app.getHttpServer()).patch(`/api/operators/${operator.id}`)
      .set('Authorization', await authorization())
      .send({ electronicInitialBalance: { balanceInUsd: 12.345, balanceInCdf: 100 } }).expect(200);

    expect(balance.body.electronicActualBalance).toEqual({ balanceInUsd: 12.35, balanceInCdf: 100 });

    await request(app.getHttpServer()).patch(`/api/operators/${operator.id}`)
      .set('Authorization', await authorization()).send({ name: 'Renamed' }).expect(403);

    actor.role = UserRole.SuperAdmin;

    await request(app.getHttpServer()).patch(`/api/operators/${operator.id}`)
      .set('Authorization', await authorization())
      .send({ realInitialCash: { cashInUsd: 10, cashInCdf: 20 } }).expect(409);

    await request(app.getHttpServer()).patch(`/api/operators/${operator.id}`)
      .set('Authorization', await authorization())
      .send({ realActualCash: { cashInUsd: 10, cashInCdf: 20 } }).expect(400);

    await request(app.getHttpServer()).post('/api/operators')
      .set('Authorization', await authorization())
      .send({ name: 'New', country: 'DRC', specificNumbers: ['97'], electronicActualBalance: { balanceInUsd: 1, balanceInCdf: 2 } })
      .expect(400);
  });

  it('adjusts only the selected currency and target, recording the authenticated user and exact before/after amounts', async () => {
    const path = '/api/operations/money-adjustments';

    const positive = await request(app.getHttpServer()).post(path)
      .set('Authorization', await authorization())
      .send({ reason: 'Test adjustment', target: 'realActualCash', adjustmentType: 'positive', adjustmentAmount: 0.105, currency: 'USD' })
      .expect(201);

    expect(positive.body).toMatchObject({
      operatorId,
      userId: actor.id,
      adjustmentAmount: 0.11,
      amountBeforeAdjustment: 10,
      amountAfterAdjustment: 10.11,
      user: { id: actor.id },
    });

    expect(positive.body.user).not.toHaveProperty('password');
    expect(operator.realActualCashInCdf).toBe(100);
    expect(operator.realInitialCashInUsd).toBe(10);

    actor.role = UserRole.SuperAdmin;

    const negative = await request(app.getHttpServer()).post(path)
      .set('Authorization', await authorization())
      .send({ reason: 'Test adjustment', operatorId, target: 'electronicActualBalance', adjustmentType: 'negative', adjustmentAmount: 0.2, currency: 'CDF' })
      .expect(201);

    expect(negative.body).toMatchObject({ amountBeforeAdjustment: 20, amountAfterAdjustment: 19.8 });
    expect(operator.electronicActualBalanceInUsd).toBe(5);
    expect(operator.electronicInitialBalanceInCdf).toBe(20);
    expect(operators.findOne).toHaveBeenCalledWith({ where: { id: operatorId }, lock: { mode: 'pessimistic_write' } });

    const history = await request(app.getHttpServer()).get(`${path}?operatorId=${operatorId}`)
      .set('Authorization', await authorization()).expect(200);

    expect(history.body).toHaveLength(2);
    expect(JSON.stringify(history.body)).not.toContain(actor.password);

    await request(app.getHttpServer()).get(`${path}/${positive.body.id}`)
      .set('Authorization', await authorization()).expect(200);
  });

  it('rejects overdrafts, spoofed actors, other operators, uninitialized funds, and rolls back if audit storage fails', async () => {
    const path = '/api/operations/money-adjustments';
    const body = { reason: 'Test adjustment', target: 'realActualCash', adjustmentType: 'negative', adjustmentAmount: 10.01, currency: 'USD' };

    await request(app.getHttpServer()).post(path).send(body).expect(401);

    await request(app.getHttpServer()).post(path)
      .set('Authorization', await authorization()).send(body).expect(400);

    expect(operator.realActualCashInUsd).toBe(10);
    expect(records).toHaveLength(0);
    expect(operators.update).not.toHaveBeenCalled();

    for (const invalid of [{ ...body, userId: actor.id }, { ...body, adjustmentAmount: -1 }, { ...body, currency: 'EUR' }]) {
      await request(app.getHttpServer()).post(path)
        .set('Authorization', await authorization()).send(invalid).expect(400);
    }

    await request(app.getHttpServer()).post(path)
      .set('Authorization', await authorization()).send({ ...body, operatorId: randomUUID() }).expect(403);

    for (const role of [UserRole.Agent, UserRole.User]) {
      actor.role = role;

      await request(app.getHttpServer()).post(path)
        .set('Authorization', await authorization()).send(body).expect(403);
    }

    actor.role = UserRole.SuperAdmin;

    await request(app.getHttpServer()).post(path)
      .set('Authorization', await authorization()).send(body).expect(400);

    actor.role = UserRole.Admin;
    operator.electronicInitialBalanceInUsd = null;
    operator.electronicInitialBalanceInCdf = null;
    operator.electronicActualBalanceInUsd = 0;
    operator.electronicActualBalanceInCdf = 0;

    await request(app.getHttpServer()).post(path)
      .set('Authorization', await authorization())
      .send({ ...body, target: 'electronicActualBalance', adjustmentType: 'positive', adjustmentAmount: 1 }).expect(409);

    adjustments.save.mockRejectedValueOnce(new Error('Audit storage failed'));
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      await request(app.getHttpServer()).post(path)
        .set('Authorization', await authorization())
        .send({ ...body, adjustmentType: 'positive', adjustmentAmount: 1 }).expect(500);
    } finally {
      errorLog.mockRestore();
    }

    expect(operator.realActualCashInUsd).toBe(10);
    expect(records).toHaveLength(0);
  });
});
