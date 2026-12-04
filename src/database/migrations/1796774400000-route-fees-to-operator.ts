import { MigrationInterface, QueryRunner } from 'typeorm';

export class RouteFeesToOperator1796774400000 implements MigrationInterface {
  name = 'RouteFeesToOperator1796774400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // Block concurrent wallet changes while old commissions are moved atomically.
    await queryRunner.query(`LOCK TABLE operators, agents, transactions IN ACCESS EXCLUSIVE MODE`);
    await queryRunner.query(`ALTER TABLE transactions
      ADD fee_allocation_version smallint NOT NULL DEFAULT 1,
      ADD fee_reallocated_at timestamptz`);
    await queryRunner.query(`ALTER TABLE transactions ALTER COLUMN fee_allocation_version SET DEFAULT 2`);
    await queryRunner.query(`ALTER TABLE transactions DROP CONSTRAINT "CHK_transactions_fees"`);
    await queryRunner.query(`ALTER TABLE transactions ADD CONSTRAINT "CHK_transactions_fees" CHECK ("fee_allocation_version" IN (1, 2)
  AND "fees" = round("transaction_amount" * "fee_percentage" / 100, 2)
  AND CASE "transaction_type"
    WHEN 'clientDeposit' THEN "fees" = 0 AND "fee_percentage" = 0
      AND "fee_recipient_type" IS NULL AND "fee_recipient_id" IS NULL
      AND "cash_currency" IS NOT NULL AND "cash_amount" IS NOT NULL
    WHEN 'clientWithdraw' THEN (
      ("fee_allocation_version" = 1 AND "fee_recipient_type" IS NOT DISTINCT FROM 'agent'
        AND "fee_recipient_id" IS NOT DISTINCT FROM "receiving_person_id")
      OR ("fee_allocation_version" = 2 AND "fee_recipient_type" IS NOT DISTINCT FROM 'operator'
        AND "fee_recipient_id" IS NOT DISTINCT FROM "operator_id")
      )
      AND "cash_currency" IS NOT NULL AND "cash_amount" IS NOT NULL
    ELSE "fee_recipient_type" IS NOT DISTINCT FROM 'operator'
      AND "fee_recipient_id" IS NOT DISTINCT FROM "operator_id"
      AND "cash_currency" IS NULL AND "cash_amount" IS NULL
  END)`);
    await queryRunner.query(`CREATE TABLE transaction_fee_reallocations (
      transaction_id uuid PRIMARY KEY REFERENCES transactions(id) ON DELETE RESTRICT,
      operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE RESTRICT,
      agent_id uuid NOT NULL REFERENCES agents(user_id) ON DELETE RESTRICT,
      currency adjustment_currency NOT NULL,
      amount numeric(14,2) NOT NULL CHECK (amount > 0),
      agent_before numeric(14,2) NOT NULL,
      agent_after numeric(14,2) NOT NULL CHECK (agent_after >= 0),
      operator_before numeric(14,2) NOT NULL,
      operator_after numeric(14,2) NOT NULL CHECK (operator_after <= 999999999999.99),
      created_at timestamptz NOT NULL DEFAULT now(),
      CHECK (agent_before - agent_after = amount AND operator_after - operator_before = amount)
    )`);
    await queryRunner.query(`DO $migration$
      DECLARE entry record; agent_before numeric; operator_before numeric; initialized boolean;
      BEGIN
        FOR entry IN SELECT id, operator_id, fee_recipient_id AS agent_id, transaction_currency AS currency, fees
          FROM transactions WHERE transaction_type = 'clientWithdraw' AND fee_recipient_type = 'agent' AND fees > 0
          ORDER BY operator_id, fee_recipient_id, transaction_currency, created_at, id
        LOOP
          SELECT CASE WHEN entry.currency = 'USD' THEN electronic_usd ELSE electronic_cdf END INTO agent_before
            FROM agents WHERE user_id = entry.agent_id AND operator_id = entry.operator_id;
          SELECT CASE WHEN entry.currency = 'USD' THEN electronic_actual_balance_usd ELSE electronic_actual_balance_cdf END,
            electronic_initial_balance_usd IS NOT NULL INTO operator_before, initialized
            FROM operators WHERE id = entry.operator_id;
          IF agent_before IS NULL OR agent_before < entry.fees THEN
            RAISE EXCEPTION 'Cannot reallocate historical fees: insufficient agent electronic funds for transaction %', entry.id;
          END IF;
          IF NOT initialized OR operator_before IS NULL OR operator_before + entry.fees > 999999999999.99 THEN
            RAISE EXCEPTION 'Cannot reallocate historical fees: operator reserve is uninitialized or would overflow for transaction %', entry.id;
          END IF;
          UPDATE agents SET
            electronic_usd = electronic_usd - CASE WHEN entry.currency = 'USD' THEN entry.fees ELSE 0 END,
            electronic_cdf = electronic_cdf - CASE WHEN entry.currency = 'CDF' THEN entry.fees ELSE 0 END
            WHERE user_id = entry.agent_id;
          UPDATE operators SET
            electronic_actual_balance_usd = electronic_actual_balance_usd + CASE WHEN entry.currency = 'USD' THEN entry.fees ELSE 0 END,
            electronic_actual_balance_cdf = electronic_actual_balance_cdf + CASE WHEN entry.currency = 'CDF' THEN entry.fees ELSE 0 END,
            updated_at = now() WHERE id = entry.operator_id;
          INSERT INTO transaction_fee_reallocations(transaction_id, operator_id, agent_id, currency, amount, agent_before, agent_after, operator_before, operator_after)
            VALUES (entry.id, entry.operator_id, entry.agent_id, entry.currency, entry.fees, agent_before, agent_before - entry.fees, operator_before, operator_before + entry.fees);
          UPDATE transactions SET fee_reallocated_at = now() WHERE id = entry.id;
        END LOOP;
      END;
      $migration$`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`LOCK TABLE operators, agents, transactions IN ACCESS EXCLUSIVE MODE`);
    const [history] = await queryRunner.query(`SELECT EXISTS(SELECT 1 FROM transaction_fee_reallocations)
      OR EXISTS(SELECT 1 FROM transactions WHERE transaction_type = 'clientWithdraw' AND fee_allocation_version = 2) AS recorded`);
    if (history.recorded) throw new Error('Cannot revert operator fee routing after reallocations or new withdrawals; a reviewed compensating migration is required');
    await queryRunner.query(`DROP TABLE transaction_fee_reallocations`);
    await queryRunner.query(`ALTER TABLE transactions DROP CONSTRAINT "CHK_transactions_fees"`);
    await queryRunner.query(`ALTER TABLE transactions ADD CONSTRAINT "CHK_transactions_fees" CHECK ("fees" = round("transaction_amount" * "fee_percentage" / 100, 2)
        AND CASE "transaction_type"
          WHEN 'clientDeposit' THEN "fees" = 0 AND "fee_percentage" = 0
            AND "fee_recipient_type" IS NULL AND "fee_recipient_id" IS NULL
            AND "cash_currency" IS NOT NULL AND "cash_amount" IS NOT NULL
          WHEN 'clientWithdraw' THEN "fee_recipient_type" IS NOT DISTINCT FROM 'agent'
            AND "fee_recipient_id" IS NOT DISTINCT FROM "receiving_person_id"
            AND "cash_currency" IS NOT NULL AND "cash_amount" IS NOT NULL
          ELSE "fee_recipient_type" IS NOT DISTINCT FROM 'operator'
            AND "fee_recipient_id" IS NOT DISTINCT FROM "operator_id"
            AND "cash_currency" IS NULL AND "cash_amount" IS NULL
        END)`);
    await queryRunner.query(`ALTER TABLE transactions DROP COLUMN fee_allocation_version, DROP COLUMN fee_reallocated_at`);
  }
}
