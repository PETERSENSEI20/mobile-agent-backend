import { seedOperators, SEEDED_OPERATORS } from '../src/database/seeds/operators.seed';
import { DashboardsModule } from '../src/dashboards/dashboards.module';
import 'dotenv/config';
import { Global, INestApplication, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { compare, hash } from 'bcryptjs';
import request from 'supertest';
import { DataSource } from 'typeorm';

import { AgentsModule } from '../src/agents/agents.module';
import { Agent } from '../src/agents/entities/agent.entity';
import { validateDatabaseEnvironment } from '../src/config/environment';
import { databaseOptions } from '../src/database/database-options';
import { OperatorClient } from '../src/operator-clients/entities/operator-client.entity';
import { OperatorClientsModule } from '../src/operator-clients/operator-clients.module';
import { OperatorSettingsModule } from '../src/operator-settings/operator-settings.module';
import { OperatorSettingsService } from '../src/operator-settings/operator-settings.service';
import { Operator } from '../src/operators/entities/operator.entity';
import { OperatorsModule } from '../src/operators/operators.module';
import { OperatorsService } from '../src/operators/operators.service';
import { MoneyAdjustment } from '../src/operations/money-adjustments/entities/money-adjustment.entity';
import { OperationsModule } from '../src/operations/operations.module';
import { Transaction } from '../src/operations/transactions/entities/transaction.entity';
import { configureApp } from '../src/setup';
import { User } from '../src/users/entities/user.entity';
import { UserRole } from '../src/users/enums/user-role.enum';
import { AuthModule } from '../src/auth/auth.module';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;

describeDatabase('Wallet flows against isolated PostgreSQL schema', () => {
  const schema = `codex_wallet_test_${randomUUID().replace(/-/g, '')}`;
  const transactionPath = '/api/operations/transactions';
  const adjustmentPath = '/api/operations/money-adjustments';
  const confirmationPassword = '123456';
  let phoneSequence = 1000000;

  let passwordHash: string;

  let database: DataSource;
  let app: INestApplication;
  let operatorId: string;
  let superAdmin: User;
  let admin: User;
  let agent: User;
  let firstClient: User;
  let secondClient: User;

  const authorization = async (actor: User) =>
    `Bearer ${await app.get(JwtService).signAsync({ sub: actor.id })}`;

  const wallet = () => database.getRepository(Agent).findOneByOrFail({ userId: agent.id });
  const reserve = () => database.getRepository(Operator).findOneByOrFail({ id: operatorId });
  const client = (person: User) => database.getRepository(OperatorClient).findOneByOrFail({ userId: person.id });

  async function addUser(role: UserRole, operator: string | null): Promise<User> {
    const id = randomUUID();
    const linkedOperator = operator
      ? await database.getRepository(Operator).findOneByOrFail({ id: operator })
      : null;
    const phoneNumber = `${linkedOperator?.specificNumbers[0] ?? '99'}${String(phoneSequence++).padStart(7, '0')}`;

    return database.getRepository(User).save({
      id,
      name: role,
      email: `${id}@example.com`,
      phoneNumber,
      countryNumberPrefix: '+243',
      password: passwordHash,
      role,
      operatorId: operator,
    });
  }

  async function fund(target: string, amount: number, type = 'positive') {
    return request(app.getHttpServer()).post(adjustmentPath)
      .set('Authorization', await authorization(admin))
      .send({ reason: 'Agent funding or recall', agentId: agent.id, target, adjustmentAmount: amount, adjustmentType: type, currency: 'USD' });
  }

  async function transact(actor: User, recipient: User, type: string, amount: number, extra = {}) {
    return request(app.getHttpServer()).post(transactionPath)
      .set('Authorization', await authorization(actor))
      .send({
        requestId: randomUUID(),
        password: confirmationPassword,
        sendingPersonId: actor.id,
        receivingPersonId: recipient.id,
        transactionType: type,
        transactionAmount: amount,
        transactionCurrency: 'USD',
        ...extra,
      });
  }

  beforeAll(async () => {
    passwordHash = await hash(confirmationPassword, 4);

    const options = databaseOptions(validateDatabaseEnvironment(process.env));

    if (options.type !== 'postgres' || !/^codex_wallet_test_[0-9a-f]{32}$/.test(schema)) {
      throw new Error('Invalid isolated database test configuration');
    }

    database = new DataSource({
      ...options,
      schema,
      extra: { options: `-c search_path=${schema}` },
    });

    await database.initialize();
    await database.query(`CREATE SCHEMA "${schema}"`);
    await database.runMigrations();

    // Exercise reversal while the new schema has no money or history yet.
    await database.undoLastMigration();
    await database.undoLastMigration();
    await database.undoLastMigration();

    const legacyId = randomUUID();

    await database.query(`INSERT INTO "users" ("id", "name", "email", "phone_number", "password", "role")
      VALUES ($1, 'Legacy SuperAdmin', $2, '0999999999', $3, 'superAdmin')
    `, [legacyId, `${legacyId}@example.com`, passwordHash]);

    await database.runMigrations();

    const [migrated] = await database.query(`SELECT "phone_number", "country_number_prefix", "password" FROM "users" WHERE "id" = $1`, [legacyId]);

    expect(migrated).toEqual({ phone_number: '999999999', country_number_prefix: '+243', password: passwordHash });

    @Global()
    @Module({
      providers: [{ provide: DataSource, useValue: database }],
      exports: [DataSource],
    })
    class TestDatabaseModule {}

    const testing = await Test.createTestingModule({
      imports: [
        TestDatabaseModule,
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_SECRET: 'database-test-secret' })],
        }),
        OperatorsModule,
        OperationsModule,
        AgentsModule,
        OperatorClientsModule,
        OperatorSettingsModule,
        AuthModule,
        DashboardsModule,
      ],
    }).compile();

    app = testing.createNestApplication();
    app.useLogger(false);
    configureApp(app);
    await app.init();
  }, 30000);

  afterAll(async () => {
    await app?.close();

    if (database?.isInitialized) {
      try {
        const [{ current_schema: currentSchema }] = await database.query('SELECT current_schema()');

        if (!/^codex_wallet_test_[0-9a-f]{32}$/.test(schema) || (currentSchema !== schema && currentSchema !== null)) {
          throw new Error('Refusing to clean a schema outside the isolated test namespace');
        }

        if (currentSchema === schema) {
          await database.query(`DROP SCHEMA "${schema}" CASCADE`);
        }
      } finally {
        await database.destroy();
      }
    }
  });

  beforeEach(async () => {
    superAdmin = await addUser(UserRole.SuperAdmin, null);

    const operator = await app.get(OperatorsService).create({
      name: 'Test operator',
      country: 'DRC',
      specificNumbers: ['99'],
      realInitialCash: { cashInUsd: 1000, cashInCdf: 1000000 },
      electronicInitialBalance: { balanceInUsd: 1000, balanceInCdf: 1000000 },
    }, superAdmin);

    operatorId = operator.id;
    admin = await addUser(UserRole.Admin, operatorId);
    agent = await addUser(UserRole.Agent, operatorId);
    firstClient = await addUser(UserRole.User, operatorId);
    secondClient = await addUser(UserRole.User, operatorId);

    await app.get(OperatorSettingsService).update(operatorId, {
      exchangeRate: 2500,
      clientWithdrawFee: 10,
      clientToClientTransactionFee: 2,
    }, admin);
  });

  it('funds and recalls agent wallets from reserves, enforcing permissions and concurrent conservation', async () => {
    expect((await wallet()).electronicUsd).toBe(0);
    expect((await client(firstClient)).usdBalance).toBe(0);

    const added = await fund('agentElectronicBalance', 100);

    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({
      agentId: agent.id,
      amountBeforeAdjustment: 0,
      amountAfterAdjustment: 100,
      reserveBeforeAdjustment: 1000,
      reserveAfterAdjustment: 900,
      userId: admin.id,
    });

    expect((await fund('agentElectronicBalance', 25, 'negative')).status).toBe(201);
    expect((await wallet()).electronicUsd).toBe(75);
    expect((await reserve()).electronicActualBalanceInUsd).toBe(925);

    expect((await fund('agentCashBalance', 50)).status).toBe(201);
    expect((await fund('agentCashBalance', 20, 'negative')).status).toBe(201);
    expect((await wallet()).cashUsd).toBe(30);
    expect((await reserve()).realActualCashInUsd).toBe(970);

    const concurrent = await Promise.all([
      fund('agentElectronicBalance', 600),
      fund('agentElectronicBalance', 600),
    ]);

    expect(concurrent.map((response) => response.status).sort()).toEqual([201, 400]);
    expect((await wallet()).electronicUsd).toBe(675);
    expect((await reserve()).electronicActualBalanceInUsd).toBe(325);

    await request(app.getHttpServer()).post(adjustmentPath)
      .set('Authorization', await authorization(agent))
      .send({ reason: 'Permission check', agentId: agent.id, target: 'agentCashBalance', adjustmentType: 'positive', adjustmentAmount: 1, currency: 'USD' })
      .expect(403);

    const profile = await request(app.getHttpServer()).get(`/api/agents/${agent.id}`)
      .set('Authorization', await authorization(agent)).expect(200);

    expect(profile.body.agentCashBalance.usdBalance).toBe(30);
    expect(profile.body).not.toHaveProperty('password');

    await request(app.getHttpServer()).get(`/api/operator-clients/${secondClient.id}`)
      .set('Authorization', await authorization(firstClient)).expect(403);
  });

  it('settles cross-currency deposits and withdrawals using the operator rate and credits all fees to the operator', async () => {
    expect((await fund('agentElectronicBalance', 100)).status).toBe(201);

    const requestId = randomUUID();
    const deposit = await transact(agent, firstClient, 'clientDeposit', 2, { requestId, cashCurrency: 'CDF' });

    expect(deposit.status).toBe(201);
    expect(deposit.body).toMatchObject({ cashAmount: 5000, cashCurrency: 'CDF', exchangeRate: 2500, fees: 0, feeRecipient: null });
    expect((await wallet()).electronicUsd).toBe(98);
    expect((await wallet()).cashCdf).toBe(5000);
    expect((await client(firstClient)).usdBalance).toBe(2);

    const replay = await transact(agent, firstClient, 'clientDeposit', 2, { requestId, cashCurrency: 'CDF' });

    expect(replay.status).toBe(201);
    expect(replay.body.id).toBe(deposit.body.id);
    expect((await client(firstClient)).usdBalance).toBe(2);
    expect((await transact(agent, firstClient, 'clientDeposit', 3, { requestId, cashCurrency: 'CDF' })).status).toBe(409);

    const withdrawal = await transact(firstClient, agent, 'clientWithdraw', 1, { cashCurrency: 'CDF' });

    expect(withdrawal.status).toBe(201);
    expect(withdrawal.body).toMatchObject({
      fees: 0.1,
      feePercentage: 10,
      feeCurrency: 'USD',
      feeRecipient: { type: 'operator', id: operatorId },
      cashAmount: 2500,
    });

    expect((await client(firstClient)).usdBalance).toBe(0.9);
    expect((await wallet()).electronicUsd).toBe(99);
    expect((await wallet()).cashCdf).toBe(2500);
    expect((await reserve()).electronicActualBalanceInUsd).toBe(900.1);
    expect(withdrawal.body.balanceChanges.every((change: { ownerId: string }) => change.ownerId === firstClient.id)).toBe(true);
  });

  it('collects withdrawal fees in separate reserves and dashboard totals exactly once', async () => {
    expect((await fund('agentElectronicBalance', 100)).status).toBe(201);
    expect((await transact(agent, firstClient, 'clientDeposit', 10)).status).toBe(201);
    const requestId = randomUUID();
    const responses = await Promise.all([
      transact(firstClient, agent, 'clientWithdraw', 1, { requestId }),
      transact(firstClient, agent, 'clientWithdraw', 1, { requestId }),
    ]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    expect(responses[0].body.id).toBe(responses[1].body.id);
    expect((await reserve()).electronicActualBalanceInUsd).toBe(900.1);
    expect((await wallet()).electronicUsd).toBe(91);
    expect((await client(firstClient)).usdBalance).toBe(8.9);
    await request(app.getHttpServer()).post(adjustmentPath).set('Authorization', await authorization(admin))
      .send({ reason: 'CDF float', agentId: agent.id, target: 'agentElectronicBalance', adjustmentAmount: 1000, adjustmentType: 'positive', currency: 'CDF' }).expect(201);
    expect((await transact(agent, firstClient, 'clientDeposit', 100, { transactionCurrency: 'CDF' })).status).toBe(201);
    expect((await transact(firstClient, agent, 'clientWithdraw', 10, { transactionCurrency: 'CDF' })).status).toBe(201);
    expect((await wallet()).electronicCdf).toBe(910);
    expect((await reserve()).electronicActualBalanceInCdf).toBe(999001);
    const overview = await request(app.getHttpServer()).get('/api/dashboards/operator-admin?currency=USD')
      .set('Authorization', await authorization(admin)).expect(200);
    expect(overview.body.operators[0].feesCollected).toEqual({ USD: 0.1, CDF: 1 });
    expect(overview.body.activity.transactionsByTypeAndCurrency.find((row: any) => row.type === 'clientWithdraw')).toMatchObject({ agentFees: 0, operatorFees: 0.1 });
  });

  it('settles client transfers and credits electronic commission only to the operator', async () => {
    expect((await fund('agentElectronicBalance', 100)).status).toBe(201);
    expect((await transact(agent, firstClient, 'clientDeposit', 10)).status).toBe(201);

    const transfer = await transact(firstClient, secondClient, 'clientToClientTransaction', 2);

    expect(transfer.status).toBe(201);
    expect(transfer.body).toMatchObject({
      fees: 0.04,
      feePercentage: 2,
      feeRecipient: { type: 'operator', id: operatorId },
      cashAmount: null,
      cashCurrency: null,
    });

    expect((await client(firstClient)).usdBalance).toBe(7.96);
    expect((await client(secondClient)).usdBalance).toBe(2);
    expect((await reserve()).electronicActualBalanceInUsd).toBe(900.04);
    expect((await wallet()).electronicUsd).toBe(90);

    await request(app.getHttpServer()).post(transactionPath)
      .set('Authorization', await authorization(firstClient))
      .send({ requestId: randomUUID(), password: confirmationPassword, sendingPersonId: secondClient.id, receivingPersonId: firstClient.id,
        transactionType: 'clientToClientTransaction', transactionAmount: 1, transactionCurrency: 'USD' })
      .expect(403);

    const unrelated = await addUser(UserRole.User, operatorId);

    await request(app.getHttpServer()).get(`${transactionPath}/${transfer.body.id}`)
      .set('Authorization', await authorization(unrelated)).expect(403);
  });

  it('rejects missing principal/fees or cash, protects settings and membership, and rolls back late ledger failures', async () => {
    expect((await fund('agentElectronicBalance', 10)).status).toBe(201);
    expect((await transact(agent, firstClient, 'clientDeposit', 1, { cashCurrency: 'CDF' })).status).toBe(201);

    expect((await transact(firstClient, agent, 'clientWithdraw', 1)).status).toBe(400);
    expect((await transact(firstClient, agent, 'clientWithdraw', 0.5)).status).toBe(400);
    expect((await client(firstClient)).usdBalance).toBe(1);
    expect((await wallet()).electronicUsd).toBe(9);

    await request(app.getHttpServer()).patch(`/api/operator-settings/${operatorId}`)
      .set('Authorization', await authorization(agent)).send({ clientWithdrawFee: 0 }).expect(403);

    await request(app.getHttpServer()).patch(`/api/users/${agent.id}`)
      .set('Authorization', await authorization(superAdmin)).send({ role: 'admin' }).expect(409);

    const otherOperator = await app.get(OperatorsService).create({ name: 'Other', country: 'DRC', specificNumbers: ['85'] }, superAdmin);
    const foreignClient = await addUser(UserRole.User, otherOperator.id);

    expect((await transact(agent, foreignClient, 'clientDeposit', 1)).status).toBe(400);

    await request(app.getHttpServer()).patch(`/api/operator-settings/${operatorId}`)
      .set('Authorization', await authorization(admin)).send({ allowedCurrencies: ['USD'] }).expect(200);

    expect((await transact(agent, firstClient, 'clientDeposit', 1, { cashCurrency: 'CDF' })).status).toBe(400);

    await database.query(`CREATE FUNCTION "test_reject_transaction"() RETURNS trigger AS $function$
      BEGIN RAISE EXCEPTION 'Injected ledger failure'; END;
      $function$ LANGUAGE plpgsql`);
    await database.query(`CREATE TRIGGER "test_reject_transaction" BEFORE INSERT ON "transactions"
      FOR EACH ROW EXECUTE FUNCTION "test_reject_transaction"()`);

    try {
      expect((await transact(firstClient, secondClient, 'clientToClientTransaction', 0.5)).status).toBe(500);
    } finally {
      await database.query(`DROP TRIGGER "test_reject_transaction" ON "transactions"`);
      await database.query(`DROP FUNCTION "test_reject_transaction"()`);
    }

    expect((await client(firstClient)).usdBalance).toBe(1);
    expect((await wallet()).electronicUsd).toBe(9);
    expect((await wallet()).cashUsd).toBe(0);
    expect((await reserve()).electronicActualBalanceInUsd).toBe(990);
    expect(await database.getRepository(Transaction).countBy({ operatorId })).toBe(1);
    expect(await database.getRepository(MoneyAdjustment).countBy({ operatorId })).toBe(1);
  });

  it('requires the current sender password for agent/client transactions and retries without storing secrets or fingerprints', async () => {
    expect((await fund('agentElectronicBalance', 100)).status).toBe(201);
    expect((await fund('agentCashBalance', 10)).status).toBe(201);

    const body = {
      requestId: randomUUID(),
      sendingPersonId: agent.id,
      receivingPersonId: firstClient.id,
      transactionType: 'clientDeposit',
      transactionAmount: 1,
      transactionCurrency: 'USD',
    };

    await request(app.getHttpServer()).post(transactionPath)
      .set('Authorization', await authorization(agent)).send(body).expect(400);

    expect((await transact(agent, firstClient, 'clientDeposit', 1, { password: '999999' })).status).toBe(401);
    expect((await wallet()).electronicUsd).toBe(100);
    expect((await client(firstClient)).usdBalance).toBe(0);
    expect(await database.getRepository(Transaction).countBy({ operatorId })).toBe(0);

    const deposited = await transact(agent, firstClient, 'clientDeposit', 1, { requestId: body.requestId });

    expect(deposited.status).toBe(201);
    expect(JSON.stringify(deposited.body)).not.toContain(confirmationPassword);
    expect(JSON.stringify(deposited.body)).not.toContain(passwordHash);

    for (const type of ['clientWithdraw', 'clientToClientTransaction']) {
      const recipient = type === 'clientWithdraw' ? agent : secondClient;

      expect((await transact(firstClient, recipient, type, 0.1, { password: '999999' })).status).toBe(401);
    }

    expect((await client(firstClient)).usdBalance).toBe(1);
    expect((await transact(firstClient, secondClient, 'clientToClientTransaction', 0.5)).status).toBe(201);
    expect((await transact(firstClient, agent, 'clientWithdraw', 0.1)).status).toBe(201);

    const changedPassword = '654321';

    await database.getRepository(User).update(agent.id, { password: await hash(changedPassword, 4) });

    expect((await transact(agent, firstClient, 'clientDeposit', 1, { requestId: body.requestId })).status).toBe(401);

    const replay = await transact(agent, firstClient, 'clientDeposit', 1, {
      requestId: body.requestId,
      password: changedPassword,
    });

    expect(replay.status).toBe(201);
    expect(replay.body.id).toBe(deposited.body.id);
    expect((await client(firstClient)).usdBalance).toBe(0.38);
    expect(await database.getRepository(Transaction).countBy({ operatorId })).toBe(3);

    const [stored] = await database.query(`SELECT row_to_json(t) AS record FROM "transactions" t WHERE "id" = $1`, [deposited.body.id]);

    expect(stored.record).not.toHaveProperty('request_fingerprint');
    expect(JSON.stringify(stored.record)).not.toContain(confirmationPassword);
    expect(JSON.stringify(stored.record)).not.toContain(passwordHash);

    const columns = await database.query(`
      SELECT "column_name" FROM information_schema.columns
      WHERE "table_schema" = $1 AND "table_name" = 'transactions'
      AND "column_name" IN ('request_fingerprint', 'password')
    `, [schema]);

    expect(columns).toHaveLength(0);
  });

  it('enforces the superAdmin/admin/agent/client provisioning hierarchy with hashed default PINs', async () => {
    const create = async (actor: User, role: UserRole, operator = operatorId) =>
      request(app.getHttpServer()).post('/api/users')
        .set('Authorization', await authorization(actor))
        .send({ name: `New ${role}`, role, operatorId: operator, phoneNumber: `99${phoneSequence++}` });

    const createdAdmin = await create(superAdmin, UserRole.Admin);
    const createdAgent = await create(admin, UserRole.Agent);

    expect(createdAdmin.status).toBe(201);
    expect(createdAgent.status).toBe(201);
    expect((await create(admin, UserRole.Admin)).status).toBe(201);

    const newAgent = await database.getRepository(User).findOneByOrFail({ id: createdAgent.body.id });
    const createdClient = await create(newAgent, UserRole.User);

    expect(createdClient.status).toBe(201);
    expect(createdClient.body).toMatchObject({ email: null, countryNumberPrefix: '+243', role: 'user', operatorId });
    expect(createdClient.body).not.toHaveProperty('password');
    expect((await client(Object.assign(new User(), { id: createdClient.body.id }))).usdBalance).toBe(0);

    const stored = await database.getRepository(User).createQueryBuilder('user')
      .addSelect('user.password').where('user.id = :id', { id: createdClient.body.id }).getOneOrFail();

    expect(stored.password).not.toBe('000000');
    expect(await compare('000000', stored.password)).toBe(true);
    expect((await create(superAdmin, UserRole.User)).status).toBe(201);
    expect((await create(admin, UserRole.User)).status).toBe(403);
    expect((await create(newAgent, UserRole.Admin)).status).toBe(403);
    expect((await create(firstClient, UserRole.User)).status).toBe(403);

    const other = await app.get(OperatorsService).create({ name: 'Other operator', country: 'DRC', specificNumbers: ['99'] }, superAdmin);

    expect((await create(newAgent, UserRole.User, other.id)).status).toBe(403);
    expect((await create(admin, UserRole.Agent, other.id)).status).toBe(403);

    await request(app.getHttpServer()).post('/api/users')
      .send({ name: 'Public', role: 'user', operatorId, phoneNumber: `99${phoneSequence++}` }).expect(401);
  });

  it('normalizes phone identities, permits missing emails, and enforces operator prefixes on writes and operator edits', async () => {
    const national = `99${phoneSequence++}`;
    const body = { name: 'Client', role: 'user', operatorId, phoneNumber: `+243${national}` };

    const created = await request(app.getHttpServer()).post('/api/users')
      .set('Authorization', await authorization(superAdmin)).send(body).expect(201);

    expect(created.body).toMatchObject({ phoneNumber: national, countryNumberPrefix: '+243', email: null });

    await request(app.getHttpServer()).post('/api/users')
      .set('Authorization', await authorization(superAdmin))
      .send({ ...body, phoneNumber: `0${national}` }).expect(409);

    const foreign = await request(app.getHttpServer()).post('/api/users')
      .set('Authorization', await authorization(superAdmin))
      .send({ ...body, phoneNumber: national, countryNumberPrefix: '+242', email: null }).expect(201);

    const foreignLogin = await request(app.getHttpServer()).post('/api/auth/login')
      .send({ identifier: national, countryNumberPrefix: '+242', password: '000000' }).expect(200);

    expect(foreignLogin.body.user.id).toBe(foreign.body.id);

    for (const role of ['admin', 'agent', 'user']) {
      await request(app.getHttpServer()).post('/api/users')
        .set('Authorization', await authorization(superAdmin))
        .send({ ...body, role, phoneNumber: `85${phoneSequence++}` }).expect(400);
    }

    await request(app.getHttpServer()).post('/api/users')
      .set('Authorization', await authorization(superAdmin))
      .send({ name: 'Extra superAdmin', role: 'superAdmin', phoneNumber: `12${phoneSequence++}` }).expect(201);

    for (const invalid of [
      { ...body, phoneNumber: undefined },
      { ...body, name: undefined },
      { ...body, role: undefined },
      { ...body, operatorId: undefined },
      { ...body, countryNumberPrefix: '243' },
      { ...body, phoneNumber: '99012345' },
      { ...body, password: '123456' },
    ]) {
      await request(app.getHttpServer()).post('/api/users')
        .set('Authorization', await authorization(superAdmin)).send(invalid).expect(400);
    }

    await request(app.getHttpServer()).patch(`/api/users/${created.body.id}`)
      .set('Authorization', foreignLogin.body.accessToken ? `Bearer ${foreignLogin.body.accessToken}` : '')
      .send({ phoneNumber: `85${phoneSequence++}` }).expect(403);

    await request(app.getHttpServer()).patch(`/api/users/${created.body.id}`)
      .set('Authorization', await authorization(superAdmin))
      .send({ phoneNumber: `85${phoneSequence++}` }).expect(400);

    await expect(database.getRepository(User).update(created.body.id, { phoneNumber: `85${phoneSequence++}` }))
      .rejects.toMatchObject({ driverError: { constraint: 'CHK_users_operator_phone' } });

    await request(app.getHttpServer()).patch(`/api/operators/${operatorId}`)
      .set('Authorization', await authorization(superAdmin)).send({ specificNumbers: ['97'] }).expect(409);

    await request(app.getHttpServer()).patch(`/api/operators/${operatorId}`)
      .set('Authorization', await authorization(superAdmin)).send({ specificNumbers: ['99', '97'] }).expect(200);
  });

  it('logs in with the default PIN, changes it to exactly six digits, and uses the new PIN for transaction confirmation', async () => {
    const phoneNumber = `99${phoneSequence++}`;
    const created = await request(app.getHttpServer()).post('/api/users')
      .set('Authorization', await authorization(agent))
      .send({ name: 'New client', role: 'user', operatorId, phoneNumber }).expect(201);

    const login = await request(app.getHttpServer()).post('/api/auth/login')
      .send({ identifier: `0${phoneNumber}`, password: '000000' }).expect(200);

    expect(login.body.user).toMatchObject({ id: created.body.id, email: null, phoneNumber, countryNumberPrefix: '+243' });
    expect(login.body.user).not.toHaveProperty('password');
    expect(app.get(JwtService).decode(login.body.accessToken)).not.toHaveProperty('exp');

    for (const password of ['12345', '1234567', '12a456', '12#456', 123456]) {
      await request(app.getHttpServer()).patch(`/api/users/${created.body.id}`)
        .set('Authorization', `Bearer ${login.body.accessToken}`).send({ password }).expect(400);
    }

    await request(app.getHttpServer()).patch(`/api/users/${created.body.id}`)
      .set('Authorization', `Bearer ${login.body.accessToken}`).send({ password: '654321', email: null }).expect(200);

    await request(app.getHttpServer()).post('/api/auth/login')
      .send({ identifier: phoneNumber, password: '000000' }).expect(401);

    await request(app.getHttpServer()).post('/api/auth/login')
      .send({ identifier: phoneNumber, password: '654321' }).expect(200);

    expect((await fund('agentElectronicBalance', 10)).status).toBe(201);

    const person = await database.getRepository(User).findOneByOrFail({ id: created.body.id });

    expect((await transact(agent, person, 'clientDeposit', 1)).status).toBe(201);
    expect((await transact(person, secondClient, 'clientToClientTransaction', 0.1, { password: '000000' })).status).toBe(401);
    expect((await transact(person, secondClient, 'clientToClientTransaction', 0.1, { password: '654321' })).status).toBe(201);
  });
  it('requires adjustment reasons and applies filters without allowing cross-operator or cross-user reads', async () => {
    const body = { target: 'realActualCash', currency: 'USD', adjustmentType: 'positive', adjustmentAmount: 1 };

    for (const reason of [undefined, '', '   ']) {
      await request(app.getHttpServer()).post(adjustmentPath)
        .set('Authorization', await authorization(admin)).send({ ...body, reason }).expect(400);
    }

    const adjusted = await request(app.getHttpServer()).post(adjustmentPath)
      .set('Authorization', await authorization(admin)).send({ ...body, reason: '  Till correction  ' }).expect(201);

    expect(adjusted.body.reason).toBe('Till correction');

    const other = await app.get(OperatorsService).create({
      name: 'Private operator', country: 'DRC', specificNumbers: ['99'],
      realInitialCash: { cashInUsd: 10, cashInCdf: 10 },
    }, superAdmin);
    const otherAdmin = await addUser(UserRole.Admin, other.id);

    const foreign = await request(app.getHttpServer()).post(adjustmentPath)
      .set('Authorization', await authorization(otherAdmin)).send({ ...body, reason: 'Private reason' }).expect(201);

    const list = await request(app.getHttpServer()).get(`${adjustmentPath}?search=Till&currency=USD&limit=1`)
      .set('Authorization', await authorization(admin)).expect(200);

    expect(list.body.map((row: { id: string }) => row.id)).toEqual([adjusted.body.id]);
    await request(app.getHttpServer()).get(`${adjustmentPath}/${foreign.body.id}`)
      .set('Authorization', await authorization(admin)).expect(403);

    for (const path of ['/api/users', '/api/agents', '/api/operator-clients', '/api/operators', adjustmentPath, transactionPath]) {
      await request(app.getHttpServer()).get(`${path}?operatorId=${other.id}`)
        .set('Authorization', await authorization(admin)).expect(403);
    }

    for (const person of [firstClient]) {
      await request(app.getHttpServer()).get(`/api/users?userId=${secondClient.id}`)
        .set('Authorization', await authorization(person)).expect(403);
      await request(app.getHttpServer()).get(`/api/users/${secondClient.id}`)
        .set('Authorization', await authorization(person)).expect(403);
      await request(app.getHttpServer()).get(`/api/operators/${operatorId}`)
        .set('Authorization', await authorization(person)).expect(403);
    }

    const own = await request(app.getHttpServer()).get(`/api/users?search=${firstClient.phoneNumber}&limit=1`)
      .set('Authorization', await authorization(firstClient)).expect(200);

    expect(own.body.map((row: { id: string }) => row.id)).toEqual([firstClient.id]);
    expect(own.body[0]).not.toHaveProperty('password');
  });

  it('returns correct role-specific dashboard balances, commissions, activity, and client attribution', async () => {
    expect((await fund('agentElectronicBalance', 100)).status).toBe(201);
    expect((await transact(agent, firstClient, 'clientDeposit', 10)).status).toBe(201);
    expect((await transact(firstClient, secondClient, 'clientToClientTransaction', 2)).status).toBe(201);
    expect((await transact(firstClient, agent, 'clientWithdraw', 1)).status).toBe(201);

    await request(app.getHttpServer()).post('/api/users')
      .set('Authorization', await authorization(agent))
      .send({ name: 'Attributed client', role: 'user', operatorId, phoneNumber: `99${phoneSequence++}` }).expect(201);

    const agentView = await request(app.getHttpServer()).get('/api/dashboards/agents?recentLimit=1')
      .set('Authorization', await authorization(agent)).expect(200);

    expect(agentView.body.agentElectronicBalance.USD).toBe(91);
    expect(agentView.body.agentCashBalance.USD).toBe(9);
    expect(agentView.body.clientsCreated).toMatchObject({ total: 1, duringPeriod: 1 });
    expect(agentView.body.activity.currentWeek.transactions).toBe(2);
    expect(agentView.body.activity.recentOperations).toHaveLength(1);

    const clientView = await request(app.getHttpServer()).get('/api/dashboards/clients')
      .set('Authorization', await authorization(firstClient)).expect(200);

    expect(clientView.body.userBalance.USD).toBe(6.86);
    expect(clientView.body.activity.transactionCount).toBe(3);
    expect(clientView.body.activity.adjustmentCount).toBe(0);
    expect(clientView.body).not.toHaveProperty('operators');

    const adminView = await request(app.getHttpServer()).get('/api/dashboards/operator-admin')
      .set('Authorization', await authorization(admin)).expect(200);

    expect(adminView.body.operatorCount).toBe(1);
    expect(adminView.body.operators[0].id).toBe(operatorId);
    expect(adminView.body.operators[0].electronicActualBalance.USD).toBe(900.14);
    expect(adminView.body.activity.transactionCount).toBe(3);

    const general = await request(app.getHttpServer()).get(`/api/dashboards/super-admin?operatorId=${operatorId}`)
      .set('Authorization', await authorization(superAdmin)).expect(200);

    expect(general.body.operatorCount).toBe(1);
    expect(general.body.usersByRole).toMatchObject({ admin: 1, agent: 1, user: 3 });
    expect(JSON.stringify(general.body)).not.toContain('password');

    const filtered = await request(app.getHttpServer()).get('/api/dashboards/agents?currency=CDF')
      .set('Authorization', await authorization(agent)).expect(200);

    expect(filtered.body.activity.transactionCount).toBe(0);
    await request(app.getHttpServer()).get('/api/dashboards/super-admin')
      .set('Authorization', await authorization(agent)).expect(403);
    await request(app.getHttpServer()).get(`/api/dashboards/operator-admin?operatorId=${randomUUID()}`)
      .set('Authorization', await authorization(admin)).expect(403);
    await request(app.getHttpServer()).get('/api/dashboards/clients?from=2026-12-02&to=2026-01-01')
      .set('Authorization', await authorization(firstClient)).expect(400);
  });

  it('seeds both operators and their six users without funding agents or resetting existing money/passwords', async () => {
    await database.transaction((manager) => seedOperators(manager, superAdmin));

    for (const definition of SEEDED_OPERATORS) {
      const seeded = await database.getRepository(Operator).findOneByOrFail({ id: definition.id });
      const users = await database.getRepository(User).findBy({ operatorId: definition.id });

      expect(seeded.specificNumbers).toEqual([...definition.specificNumbers]);
      expect(seeded).toMatchObject({
        realInitialCashInUsd: 100000, realInitialCashInCdf: 1000000,
        electronicInitialBalanceInUsd: 100000, electronicInitialBalanceInCdf: 1000000,
        realActualCashInUsd: 100000, realActualCashInCdf: 1000000,
        electronicActualBalanceInUsd: 100000, electronicActualBalanceInCdf: 1000000,
      });
      expect(users).toHaveLength(6);

      for (const role of [UserRole.Admin, UserRole.Agent, UserRole.User]) {
        expect(users.filter((user) => user.role === role)).toHaveLength(2);
      }

      const agents = await database.getRepository(Agent).findBy({ operatorId: definition.id });
      const clients = await database.getRepository(OperatorClient).findBy({ operatorId: definition.id });

      expect(agents).toHaveLength(2);
      expect(clients).toHaveLength(2);
      expect(agents.every((profile) => profile.cashUsd === 0 && profile.cashCdf === 0 && profile.electronicUsd === 0 && profile.electronicCdf === 0)).toBe(true);
      expect(clients.every((profile) => profile.usdBalance === 0 && profile.cdfBalance === 0)).toBe(true);
      expect(users.filter((user) => user.role === UserRole.User).every((user) => agents.some((profile) => profile.userId === user.createdById))).toBe(true);
    }

    const seededAgent = await database.getRepository(Agent).findOneByOrFail({ operatorId: SEEDED_OPERATORS[0].id });
    const confirmation = await request(app.getHttpServer()).post('/api/auth/login')
      .send({ identifier: '990000003', password: '000000' }).expect(200);

    expect(confirmation.body.user.role).toBe('agent');

    await request(app.getHttpServer()).post(adjustmentPath)
      .set('Authorization', await authorization(superAdmin))
      .send({ operatorId: seededAgent.operatorId, agentId: seededAgent.userId,
        target: 'agentElectronicBalance', adjustmentAmount: 1, adjustmentType: 'positive', currency: 'USD', reason: 'Verify reruns preserve activity' }).expect(201);

    const changedHash = await hash('654321', 4);
    await database.getRepository(User).update(seededAgent.userId, { password: changedHash });
    await database.transaction((manager) => seedOperators(manager, superAdmin));

    expect(await database.getRepository(User).countBy({ operatorId: SEEDED_OPERATORS[0].id })).toBe(6);
    expect((await database.getRepository(Operator).findOneByOrFail({ id: SEEDED_OPERATORS[0].id })).electronicActualBalanceInUsd).toBe(99999);
    expect((await database.getRepository(Agent).findOneByOrFail({ userId: seededAgent.userId })).electronicUsd).toBe(1);

    const [stored] = await database.query('SELECT password FROM users WHERE id = $1', [seededAgent.userId]);
    expect(stored.password).toBe(changedHash);
  });

  it('lets agents discover all clients in their operator without exposing balances or granting write access', async () => {
    const authorizationHeader = await authorization(agent);
    const list = await request(app.getHttpServer()).get('/api/operator-clients')
      .set('Authorization', authorizationHeader).expect(200);

    expect(list.body.map((row: { id: string }) => row.id).sort()).toEqual([firstClient.id, secondClient.id].sort());

    const selected = await request(app.getHttpServer()).get(`/api/operator-clients?userId=${firstClient.id}&search=${firstClient.phoneNumber}&limit=1`)
      .set('Authorization', authorizationHeader).expect(200);

    expect(selected.body).toHaveLength(1);
    expect(selected.body[0].id).toBe(firstClient.id);
    expect(selected.body[0]).not.toHaveProperty('userBalance');
    expect(selected.body[0]).not.toHaveProperty('password');

    for (const person of [firstClient, secondClient]) {
      for (const path of ['/api/operator-clients', '/api/users']) {
        const response = await request(app.getHttpServer()).get(`${path}/${person.id}`)
          .set('Authorization', authorizationHeader).expect(200);

        expect(response.body.id).toBe(person.id);
        expect(response.body).not.toHaveProperty('userBalance');
        expect(response.body).not.toHaveProperty('password');
      }
    }

    const userList = await request(app.getHttpServer()).get('/api/users?role=user')
      .set('Authorization', authorizationHeader).expect(200);

    expect(userList.body.map((row: { id: string }) => row.id).sort()).toEqual([firstClient.id, secondClient.id].sort());

    await request(app.getHttpServer()).patch(`/api/users/${firstClient.id}`)
      .set('Authorization', authorizationHeader).send({ password: '654321' }).expect(403);
    await request(app.getHttpServer()).delete(`/api/users/${firstClient.id}`)
      .set('Authorization', authorizationHeader).expect(403);

    expect((await fund('agentElectronicBalance', 10)).status).toBe(201);
    expect((await transact(agent, firstClient, 'clientDeposit', 1)).status).toBe(201);

    const own = await request(app.getHttpServer()).get(`/api/operator-clients/${firstClient.id}`)
      .set('Authorization', await authorization(firstClient)).expect(200);

    expect(own.body.userBalance.usdBalance).toBe(1);
  });

  it('keeps agent client discovery isolated from other operators, staff, and client-to-client reads', async () => {
    const otherOperator = await app.get(OperatorsService).create({ name: 'Foreign lookup operator', country: 'DRC', specificNumbers: ['85'] }, superAdmin);
    const otherClient = await addUser(UserRole.User, otherOperator.id);
    const otherAgent = await addUser(UserRole.Agent, operatorId);
    const header = await authorization(agent);

    for (const path of ['/api/operator-clients', '/api/users']) {
      await request(app.getHttpServer()).get(`${path}?operatorId=${otherOperator.id}`)
        .set('Authorization', header).expect(403);
      await request(app.getHttpServer()).get(`${path}/${otherClient.id}`)
        .set('Authorization', header).expect(403);
      await request(app.getHttpServer()).get(`${path}?userId=${otherClient.id}`)
        .set('Authorization', header).expect(200).expect(({ body }) => expect(body).toEqual([]));
    }

    for (const person of [admin, otherAgent]) {
      await request(app.getHttpServer()).get(`/api/users/${person.id}`)
        .set('Authorization', header).expect(403);
      await request(app.getHttpServer()).get(`/api/users?userId=${person.id}`)
        .set('Authorization', header).expect(200).expect(({ body }) => expect(body).toEqual([]));
    }

    await request(app.getHttpServer()).get(`/api/agents/${otherAgent.id}`)
      .set('Authorization', header).expect(403);
    await request(app.getHttpServer()).get(`/api/operator-clients/${secondClient.id}`)
      .set('Authorization', await authorization(firstClient)).expect(403);
    await request(app.getHttpServer()).get(`/api/users/${secondClient.id}`)
      .set('Authorization', await authorization(firstClient)).expect(403);
  });

});
