import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWalletsAndTransactions1796428800000 implements MigrationInterface {
  name = 'AddWalletsAndTransactions1796428800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "agents" (
      "user_id" uuid NOT NULL,
      "operator_id" uuid NOT NULL,
      "cash_usd" numeric(14,2) NOT NULL DEFAULT 0,
      "cash_cdf" numeric(14,2) NOT NULL DEFAULT 0,
      "electronic_usd" numeric(14,2) NOT NULL DEFAULT 0,
      "electronic_cdf" numeric(14,2) NOT NULL DEFAULT 0,
      "created_at" timestamptz NOT NULL DEFAULT now(),
      "updated_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_agents" PRIMARY KEY ("user_id"),
      CONSTRAINT "FK_agents_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_agents_operator" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE RESTRICT,
      CONSTRAINT "CHK_agents_balances" CHECK (
        "cash_usd" BETWEEN 0 AND 999999999999.99
        AND "cash_cdf" BETWEEN 0 AND 999999999999.99
        AND "electronic_usd" BETWEEN 0 AND 999999999999.99
        AND "electronic_cdf" BETWEEN 0 AND 999999999999.99
      )
    )`);

    await queryRunner.query(`CREATE TABLE "operator_clients" (
      "user_id" uuid NOT NULL,
      "operator_id" uuid NOT NULL,
      "usd_balance" numeric(14,2) NOT NULL DEFAULT 0,
      "cdf_balance" numeric(14,2) NOT NULL DEFAULT 0,
      "created_at" timestamptz NOT NULL DEFAULT now(),
      "updated_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_operator_clients" PRIMARY KEY ("user_id"),
      CONSTRAINT "FK_operator_clients_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_operator_clients_operator" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE RESTRICT,
      CONSTRAINT "CHK_operator_clients_balances" CHECK (
        "usd_balance" BETWEEN 0 AND 999999999999.99
        AND "cdf_balance" BETWEEN 0 AND 999999999999.99
      )
    )`);

    await queryRunner.query(`CREATE TABLE "operator_settings" (
      "operator_id" uuid NOT NULL,
      "allowed_currencies" "adjustment_currency"[] NOT NULL DEFAULT ARRAY['USD','CDF']::adjustment_currency[],
      "exchange_rate" numeric(15,8),
      "client_withdraw_fee" numeric(7,4) NOT NULL DEFAULT 0,
      "client_transfer_fee" numeric(7,4) NOT NULL DEFAULT 0,
      "updated_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_operator_settings" PRIMARY KEY ("operator_id"),
      CONSTRAINT "FK_operator_settings_operator" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE CASCADE,
      CONSTRAINT "CHK_operator_settings_values" CHECK (
        cardinality("allowed_currencies") > 0
        AND array_position("allowed_currencies", NULL) IS NULL
        AND ("exchange_rate" IS NULL OR "exchange_rate" BETWEEN 0.00000001 AND 1000000)
        AND "client_withdraw_fee" BETWEEN 0 AND 100
        AND "client_transfer_fee" BETWEEN 0 AND 100
      )
    )`);

    await queryRunner.query(`CREATE TYPE "transaction_type" AS ENUM ('clientWithdraw', 'clientDeposit', 'clientToClientTransaction')`);

    await queryRunner.query(`CREATE TABLE "transactions" (
      "id" uuid NOT NULL,
      "request_id" uuid NOT NULL,
      "request_fingerprint" varchar(64) NOT NULL,
      "operator_id" uuid NOT NULL,
      "sending_person_id" uuid NOT NULL,
      "receiving_person_id" uuid NOT NULL,
      "created_by_id" uuid NOT NULL,
      "transaction_type" "transaction_type" NOT NULL,
      "transaction_amount" numeric(14,2) NOT NULL,
      "transaction_currency" "adjustment_currency" NOT NULL,
      "cash_currency" "adjustment_currency",
      "cash_amount" numeric(14,2),
      "exchange_rate" numeric(15,8),
      "fees" numeric(14,2) NOT NULL DEFAULT 0,
      "fee_percentage" numeric(7,4) NOT NULL,
      "fee_recipient_type" varchar(8),
      "fee_recipient_id" uuid,
      "balance_changes" jsonb NOT NULL,
      "created_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_transactions" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_transactions_actor_request" UNIQUE ("created_by_id", "request_id"),
      CONSTRAINT "FK_transactions_operator" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_transactions_sender" FOREIGN KEY ("sending_person_id") REFERENCES "users"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_transactions_recipient" FOREIGN KEY ("receiving_person_id") REFERENCES "users"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_transactions_actor" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT,
      CONSTRAINT "CHK_transactions_amounts" CHECK (
        "transaction_amount" BETWEEN 0.01 AND 999999999999.99
        AND "fees" BETWEEN 0 AND 999999999999.99
        AND "fee_percentage" BETWEEN 0 AND 100
        AND ("cash_amount" IS NULL OR "cash_amount" BETWEEN 0.01 AND 999999999999.99)
        AND "sending_person_id" <> "receiving_person_id"
      ),
      CONSTRAINT "CHK_transactions_fees" CHECK (
        "fees" = round("transaction_amount" * "fee_percentage" / 100, 2)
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
        END
      )
    )`);

    await queryRunner.query(`CREATE INDEX "IDX_transactions_operator_created" ON "transactions" ("operator_id", "created_at")`);

    // Rebuild the enum so new values can be used within this same migration transaction.
    await queryRunner.query(`ALTER TYPE "adjustment_target" RENAME TO "adjustment_target_old"`);
    await queryRunner.query(`CREATE TYPE "adjustment_target" AS ENUM ('realActualCash', 'electronicActualBalance', 'agentCashBalance', 'agentElectronicBalance')`);
    await queryRunner.query(`ALTER TABLE "money_adjustments" ALTER COLUMN "target" TYPE "adjustment_target" USING "target"::text::adjustment_target`);
    await queryRunner.query(`DROP TYPE "adjustment_target_old"`);

    await queryRunner.query(`ALTER TABLE "money_adjustments"
      ADD "agent_id" uuid,
      ADD "reserve_before_adjustment" numeric(14,2),
      ADD "reserve_after_adjustment" numeric(14,2),
      ADD CONSTRAINT "FK_money_adjustments_agent" FOREIGN KEY ("agent_id") REFERENCES "agents"("user_id") ON DELETE RESTRICT,
      ADD CONSTRAINT "CHK_money_adjustments_agent_transfer" CHECK (
        CASE WHEN "target" IN ('agentCashBalance', 'agentElectronicBalance') THEN
          "agent_id" IS NOT NULL
          AND "reserve_before_adjustment" IS NOT NULL
          AND "reserve_after_adjustment" IS NOT NULL
          AND "reserve_before_adjustment" BETWEEN 0 AND 999999999999.99
          AND "reserve_after_adjustment" BETWEEN 0 AND 999999999999.99
          AND "reserve_after_adjustment" - "reserve_before_adjustment"
            = "amount_before_adjustment" - "amount_after_adjustment"
        ELSE
          "agent_id" IS NULL AND "reserve_before_adjustment" IS NULL AND "reserve_after_adjustment" IS NULL
        END
      )
    `);

    await queryRunner.query(`
      CREATE FUNCTION "validate_wallet_owner"() RETURNS trigger AS $function$
      DECLARE
        owner_role user_role;
        owner_operator uuid;
      BEGIN
        SELECT "role", "operator_id" INTO owner_role, owner_operator FROM "users" WHERE "id" = NEW.user_id;

        IF owner_operator IS DISTINCT FROM NEW.operator_id
          OR (TG_TABLE_NAME = 'agents' AND owner_role IS DISTINCT FROM 'agent'::user_role)
          OR (TG_TABLE_NAME = 'operator_clients' AND owner_role IS DISTINCT FROM 'user'::user_role)
        THEN
          RAISE EXCEPTION 'Wallet owner role and operator must match' USING ERRCODE = '23514';
        END IF;

        RETURN NEW;
      END;
      $function$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`CREATE TRIGGER "TRG_agents_owner" BEFORE INSERT OR UPDATE OF "user_id", "operator_id" ON "agents" FOR EACH ROW EXECUTE FUNCTION "validate_wallet_owner"()`);
    await queryRunner.query(`CREATE TRIGGER "TRG_operator_clients_owner" BEFORE INSERT OR UPDATE OF "user_id", "operator_id" ON "operator_clients" FOR EACH ROW EXECUTE FUNCTION "validate_wallet_owner"()`);

    await queryRunner.query(`
      CREATE FUNCTION "provision_user_wallet"() RETURNS trigger AS $function$
      BEGIN
        IF NEW.operator_id IS NOT NULL AND NEW.role = 'agent' THEN
          INSERT INTO "agents" ("user_id", "operator_id") VALUES (NEW.id, NEW.operator_id) ON CONFLICT DO NOTHING;
        ELSIF NEW.operator_id IS NOT NULL AND NEW.role = 'user' THEN
          INSERT INTO "operator_clients" ("user_id", "operator_id") VALUES (NEW.id, NEW.operator_id) ON CONFLICT DO NOTHING;
        END IF;

        RETURN NEW;
      END;
      $function$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`CREATE TRIGGER "TRG_provision_user_wallet" AFTER INSERT OR UPDATE OF "role", "operator_id" ON "users" FOR EACH ROW EXECUTE FUNCTION "provision_user_wallet"()`);

    await queryRunner.query(`
      CREATE FUNCTION "protect_wallet_membership"() RETURNS trigger AS $function$
      BEGIN
        IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.operator_id IS DISTINCT FROM OLD.operator_id)
          AND (EXISTS (SELECT 1 FROM "agents" WHERE "user_id" = OLD.id)
            OR EXISTS (SELECT 1 FROM "operator_clients" WHERE "user_id" = OLD.id))
        THEN
          RAISE EXCEPTION 'Close the wallet profile before changing role or operator' USING ERRCODE = '23514';
        END IF;

        RETURN NEW;
      END;
      $function$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`CREATE TRIGGER "TRG_protect_wallet_membership" BEFORE UPDATE OF "role", "operator_id" ON "users" FOR EACH ROW EXECUTE FUNCTION "protect_wallet_membership"()`);

    await queryRunner.query(`
      CREATE FUNCTION "provision_operator_settings"() RETURNS trigger AS $function$
      BEGIN
        INSERT INTO "operator_settings" ("operator_id") VALUES (NEW.id) ON CONFLICT DO NOTHING;
        RETURN NEW;
      END;
      $function$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`CREATE TRIGGER "TRG_provision_operator_settings" AFTER INSERT ON "operators" FOR EACH ROW EXECUTE FUNCTION "provision_operator_settings"()`);

    await queryRunner.query(`INSERT INTO "agents" ("user_id", "operator_id") SELECT "id", "operator_id" FROM "users" WHERE "role" = 'agent'`);
    await queryRunner.query(`INSERT INTO "operator_clients" ("user_id", "operator_id") SELECT "id", "operator_id" FROM "users" WHERE "role" = 'user' AND "operator_id" IS NOT NULL`);
    await queryRunner.query(`INSERT INTO "operator_settings" ("operator_id") SELECT "id" FROM "operators"`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(`SELECT (
      (SELECT count(*) FROM "transactions")
      + (SELECT count(*) FROM "money_adjustments" WHERE "agent_id" IS NOT NULL)
      + (SELECT count(*) FROM "agents" WHERE "cash_usd" <> 0 OR "cash_cdf" <> 0 OR "electronic_usd" <> 0 OR "electronic_cdf" <> 0)
      + (SELECT count(*) FROM "operator_clients" WHERE "usd_balance" <> 0 OR "cdf_balance" <> 0)
    )::int AS count`);

    if (count > 0) {
      throw new Error('Cannot revert wallets while balances or transaction/agent-adjustment history exist');
    }

    await queryRunner.query(`DROP TRIGGER "TRG_protect_wallet_membership" ON "users"`);
    await queryRunner.query(`DROP TRIGGER "TRG_provision_user_wallet" ON "users"`);
    await queryRunner.query(`DROP TRIGGER "TRG_provision_operator_settings" ON "operators"`);
    await queryRunner.query(`DROP TRIGGER "TRG_agents_owner" ON "agents"`);
    await queryRunner.query(`DROP TRIGGER "TRG_operator_clients_owner" ON "operator_clients"`);

    await queryRunner.query(`DROP FUNCTION "protect_wallet_membership"()`);
    await queryRunner.query(`DROP FUNCTION "provision_user_wallet"()`);
    await queryRunner.query(`DROP FUNCTION "provision_operator_settings"()`);
    await queryRunner.query(`DROP FUNCTION "validate_wallet_owner"()`);

    await queryRunner.query(`ALTER TABLE "money_adjustments"
      DROP CONSTRAINT "CHK_money_adjustments_agent_transfer",
      DROP CONSTRAINT "FK_money_adjustments_agent",
      DROP COLUMN "agent_id",
      DROP COLUMN "reserve_before_adjustment",
      DROP COLUMN "reserve_after_adjustment"
    `);

    await queryRunner.query(`ALTER TYPE "adjustment_target" RENAME TO "adjustment_target_old"`);
    await queryRunner.query(`CREATE TYPE "adjustment_target" AS ENUM ('realActualCash', 'electronicActualBalance')`);
    await queryRunner.query(`ALTER TABLE "money_adjustments" ALTER COLUMN "target" TYPE "adjustment_target" USING "target"::text::adjustment_target`);
    await queryRunner.query(`DROP TYPE "adjustment_target_old"`);

    await queryRunner.query(`DROP TABLE "transactions"`);
    await queryRunner.query(`DROP TYPE "transaction_type"`);
    await queryRunner.query(`DROP TABLE "operator_settings"`);
    await queryRunner.query(`DROP TABLE "operator_clients"`);
    await queryRunner.query(`DROP TABLE "agents"`);
  }
}
