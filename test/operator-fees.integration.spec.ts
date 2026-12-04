import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { databaseOptions } from '../src/database/database-options';
import { validateDatabaseEnvironment } from '../src/config/environment';
import { RouteFeesToOperator1796774400000 } from '../src/database/migrations/1796774400000-route-fees-to-operator';

const describeDatabase = process.env.RUN_DB_TESTS === 'true' ? describe : describe.skip;
describeDatabase('Operator fee reallocation migration in isolated PostgreSQL schema', () => {
  let database: DataSource;
  let schema: string;
  let operator: string;
  let agent: string;
  let client: string;
  async function balances() {
    const [row] = await database.query(`SELECT a.electronic_usd::text AS agent_usd, a.electronic_cdf::text AS agent_cdf,
      o.electronic_actual_balance_usd::text AS operator_usd, o.electronic_actual_balance_cdf::text AS operator_cdf
      FROM agents a JOIN operators o ON o.id = a.operator_id WHERE a.user_id = $1`, [agent]);
    return row;
  }
  async function withdraw(currency: string, amount: number, feeRecipient = agent) {
    return database.query(`INSERT INTO transactions(id,request_id,operator_id,sending_person_id,receiving_person_id,created_by_id,
      transaction_type,transaction_amount,transaction_currency,cash_currency,cash_amount,fees,fee_percentage,fee_recipient_type,fee_recipient_id,balance_changes)
      VALUES($1,$2,$3,$4,$5,$4,'clientWithdraw',$6,$7,$7,$6,$8,10,$9,$10,'[]')`,
    [randomUUID(), randomUUID(), operator, client, agent, amount, currency, amount / 10, feeRecipient === agent ? 'agent' : 'operator', feeRecipient]);
  }
  beforeEach(async () => {
    schema = `codex_wallet_test_${randomUUID().replace(/-/g, '')}`;
    const options = databaseOptions(validateDatabaseEnvironment(process.env));
    if (options.type !== 'postgres' || !Array.isArray(options.migrations)) throw new Error('Expected PostgreSQL migrations');
    database = new DataSource({ ...options, schema, extra: { options: `-c search_path=${schema}` },
      migrations: options.migrations.filter((entry) => typeof entry !== 'function' || entry.name !== 'RouteFeesToOperator1796774400000') });
    await database.initialize(); await database.query(`CREATE SCHEMA "${schema}"`); await database.runMigrations();
    operator = randomUUID(); agent = randomUUID(); client = randomUUID();
    await database.query(`INSERT INTO operators(id,name,country,specific_numbers,electronic_initial_balance_usd,electronic_initial_balance_cdf,
      electronic_actual_balance_usd,electronic_actual_balance_cdf) VALUES($1,'Migration test','DRC',ARRAY['99'],100,10000,100,10000)`, [operator]);
    for (const [id,role,phone] of [[agent,'agent','990000001'],[client,'user','990000002']]) {
      await database.query(`INSERT INTO users(id,name,phone_number,role,operator_id,password) VALUES($1,$2::text,$3,$2::text::user_role,$4,'unused-test-hash')`, [id,role,phone,operator]);
    }
    await database.query(`UPDATE agents SET electronic_usd = 20, electronic_cdf = 200 WHERE user_id = $1`, [agent]);
    await withdraw('USD',10); await withdraw('CDF',100);
    database.migrations.push(new RouteFeesToOperator1796774400000());
  }, 30000);
  afterEach(async () => {
    if (database?.isInitialized) {
      try {
        const [{ current_schema: current }] = await database.query('SELECT current_schema()');
        if (!/^codex_wallet_test_[0-9a-f]{32}$/.test(schema) || current !== schema) throw new Error('Unsafe test schema cleanup');
        await database.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally { await database.destroy(); }
    }
  });
  it('moves both currencies exactly once, preserves original receipts, and audits before/after balances', async () => {
    await database.runMigrations();
    expect(await balances()).toEqual({agent_usd:'19.00',agent_cdf:'190.00',operator_usd:'101.00',operator_cdf:'10010.00'});
    const rows = await database.query(`SELECT amount::text, currency, agent_before - agent_after = amount AS agent_conserved,
      operator_after - operator_before = amount AS operator_conserved FROM transaction_fee_reallocations ORDER BY amount`);
    expect(rows).toHaveLength(2);
    expect(rows.every((row: any) => row.agent_conserved && row.operator_conserved)).toBe(true);
    const [{ original }] = await database.query(`SELECT count(*)::int AS original FROM transactions WHERE fee_recipient_type='agent' AND fee_allocation_version=1 AND fee_reallocated_at IS NOT NULL`);
    expect(original).toBe(2);
    await database.runMigrations();
    expect(await balances()).toEqual({agent_usd:'19.00',agent_cdf:'190.00',operator_usd:'101.00',operator_cdf:'10010.00'});
    await expect(database.undoLastMigration()).rejects.toThrow('Cannot revert operator fee routing');
    await withdraw('USD',1,operator);
    await expect(withdraw('USD',1)).rejects.toMatchObject({driverError:{constraint:'CHK_transactions_fees'}});
  });
  it('rolls back every change if an agent has already spent the old fees', async () => {
    await database.query(`UPDATE agents SET electronic_usd = 0.5 WHERE user_id=$1`,[agent]);
    const before = await balances();
    await expect(database.runMigrations()).rejects.toThrow('insufficient agent electronic funds');
    expect(await balances()).toEqual(before);
    const [{ table }] = await database.query(`SELECT to_regclass('transaction_fee_reallocations') AS "table"`);
    expect(table).toBeNull();
  });
  it('rolls back instead of overflowing the operator electronic reserve', async () => {
    await database.query(`UPDATE operators SET electronic_actual_balance_usd = 999999999999.99 WHERE id=$1`,[operator]);
    const before = await balances();
    await expect(database.runMigrations()).rejects.toThrow('operator reserve is uninitialized or would overflow');
    expect(await balances()).toEqual(before);
  });
});
