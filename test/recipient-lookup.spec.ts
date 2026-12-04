import { INestApplication, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { configureApp } from '../src/setup';
import { TransactionsController } from '../src/operations/transactions/transactions.controller';
import { TransactionsService } from '../src/operations/transactions/transactions.service';
import { Transaction } from '../src/operations/transactions/entities/transaction.entity';
import { User } from '../src/users/entities/user.entity';
import { UserRole } from '../src/users/enums/user-role.enum';

const users = [
  { id: 'agent', name: 'Agent', role: UserRole.Agent, operatorId: 'operator-a', phoneNumber: '990000003', countryNumberPrefix: '+243' },
  { id: 'client', name: 'Client', role: UserRole.User, operatorId: 'operator-a', phoneNumber: '990000005', countryNumberPrefix: '+243' },
  { id: 'other-client', name: 'Other client', role: UserRole.User, operatorId: 'operator-a', phoneNumber: '990000006', countryNumberPrefix: '+243' },
  { id: 'foreign', name: 'Foreign', role: UserRole.User, operatorId: 'operator-b', phoneNumber: '850000005', countryNumberPrefix: '+243' },
  { id: 'admin', name: 'Admin', role: UserRole.Admin, operatorId: 'operator-a', phoneNumber: '990000001', countryNumberPrefix: '+243' },
];

describe('Exact phone recipient lookup', () => {
  let app: INestApplication;
  const findOneBy = jest.fn(async (where: Partial<User>) => users.find((user) => Object.entries(where).every(([key, value]) => user[key as keyof typeof user] === value)) ?? null);
  const path = '/api/operations/transactions/recipient-lookup';
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TransactionsController], providers: [TransactionsService, { provide: getRepositoryToken(Transaction), useValue: { manager: { getRepository: () => ({ findOneBy }) } } }],
    }).overrideGuard(JwtAuthGuard).useValue({ canActivate(context: any) {
      const req = context.switchToHttp().getRequest();
      const actor = users.find((user) => user.id === req.headers['x-test-user']);
      if (!actor) throw new UnauthorizedException();
      req.user = actor;
      return true;
    } }).compile();
    app = module.createNestApplication(); configureApp(app); await app.init();
  });
  afterAll(async () => app?.close());
  it.each(['990000005', '0990000005', '+243990000005', '+243 990-000-005'])('finds a deposit client by exact normalized number %s', async (phoneNumber) => {
    const response = await request(app.getHttpServer()).post(path).set('x-test-user', 'agent').send({ phoneNumber, transactionType: 'clientDeposit' }).expect(200);
    expect(response.body).toEqual({ id: 'client', name: 'Client', role: 'user', phoneNumber: '990000005', countryNumberPrefix: '+243' });
  });
  it('finds agents for withdrawal and clients for transfer', async () => {
    for (const [transactionType, phoneNumber, id] of [['clientWithdraw', '990000003', 'agent'], ['clientToClientTransaction', '990000006', 'other-client']]) {
      const response = await request(app.getHttpServer()).post(path).set('x-test-user', 'client').send({ phoneNumber, transactionType }).expect(200);
      expect(response.body.id).toBe(id);
    }
  });
  it('does not reveal another operator, the wrong role, or the sender', async () => {
    for (const [phoneNumber, transactionType] of [['850000005', 'clientToClientTransaction'], ['990000001', 'clientWithdraw'], ['990000005', 'clientToClientTransaction'], ['990000006', 'clientWithdraw']]) {
      await request(app.getHttpServer()).post(path).set('x-test-user', 'client').send({ phoneNumber, transactionType }).expect(404);
    }
  });
  it('rejects unsupported initiating roles and unauthenticated lookup', async () => {
    const body = { phoneNumber: '990000005', transactionType: 'clientDeposit' };
    await request(app.getHttpServer()).post(path).send(body).expect(401);
    for (const actor of ['admin', 'client']) await request(app.getHttpServer()).post(path).set('x-test-user', actor).send(body).expect(403);
    await request(app.getHttpServer()).post(path).set('x-test-user', 'agent').send({ ...body, transactionType: 'clientToClientTransaction' }).expect(403);
  });
  it('requires a complete phone and rejects arbitrary query fields', async () => {
    for (const body of [{ phoneNumber: '990', transactionType: 'clientDeposit' }, { phoneNumber: '990000005', transactionType: 'invalid' }, { phoneNumber: '990000005', transactionType: 'clientDeposit', operatorId: 'operator-b' }]) {
      await request(app.getHttpServer()).post(path).set('x-test-user', 'agent').send(body).expect(400);
    }
  });
});
