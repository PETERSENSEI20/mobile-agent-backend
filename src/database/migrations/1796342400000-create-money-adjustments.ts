import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMoneyAdjustments1796342400000 implements MigrationInterface {
  name = 'CreateMoneyAdjustments1796342400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const initialColumns = [
      'real_initial_cash_usd',
      'real_initial_cash_cdf',
      'electronic_initial_balance_usd',
      'electronic_initial_balance_cdf',
    ];

    const moneyColumns = [
      ...initialColumns,
      'real_actual_cash_usd',
      'real_actual_cash_cdf',
      'electronic_actual_balance_usd',
      'electronic_actual_balance_cdf',
    ];

    const range = moneyColumns
      .map((column) => `"${column}" BETWEEN 0 AND 999999999999.99`)
      .join(' AND ');

    const [{ count }] = await queryRunner.query(`
      SELECT count(*)::int AS count FROM "operators" WHERE NOT (${range})
    `);

    if (count > 0) {
      throw new Error('Existing operators have negative or invalid money amounts. Correct them before this migration.');
    }

    // Preserve existing initial values, including zero: they are already set.
    for (const column of initialColumns) {
      await queryRunner.query(`
        ALTER TABLE "operators"
        ALTER COLUMN "${column}" DROP NOT NULL,
        ALTER COLUMN "${column}" DROP DEFAULT
      `);
    }

    await queryRunner.query(`ALTER TABLE "operators"
      ADD CONSTRAINT "CHK_operators_money_range" CHECK (${range}),
      ADD CONSTRAINT "CHK_operators_initial_cash_pair" CHECK (
        ("real_initial_cash_usd" IS NULL) = ("real_initial_cash_cdf" IS NULL)
      ),
      ADD CONSTRAINT "CHK_operators_initial_balance_pair" CHECK (
        ("electronic_initial_balance_usd" IS NULL) = ("electronic_initial_balance_cdf" IS NULL)
      ),
      ADD CONSTRAINT "CHK_operators_uninitialized_actual" CHECK (
        ("real_initial_cash_usd" IS NOT NULL OR ("real_actual_cash_usd" = 0 AND "real_actual_cash_cdf" = 0))
        AND ("electronic_initial_balance_usd" IS NOT NULL OR ("electronic_actual_balance_usd" = 0 AND "electronic_actual_balance_cdf" = 0))
      )
    `);

    await queryRunner.query(`
      CREATE FUNCTION "initialize_operator_money"() RETURNS trigger AS $function$
      BEGIN
        IF TG_OP = 'INSERT' THEN
          NEW.real_actual_cash_usd := COALESCE(NEW.real_initial_cash_usd, 0);
          NEW.real_actual_cash_cdf := COALESCE(NEW.real_initial_cash_cdf, 0);
          NEW.electronic_actual_balance_usd := COALESCE(NEW.electronic_initial_balance_usd, 0);
          NEW.electronic_actual_balance_cdf := COALESCE(NEW.electronic_initial_balance_cdf, 0);
        ELSE
          IF (OLD.real_initial_cash_usd IS NOT NULL AND NEW.real_initial_cash_usd IS DISTINCT FROM OLD.real_initial_cash_usd)
            OR (OLD.real_initial_cash_cdf IS NOT NULL AND NEW.real_initial_cash_cdf IS DISTINCT FROM OLD.real_initial_cash_cdf)
            OR (OLD.electronic_initial_balance_usd IS NOT NULL AND NEW.electronic_initial_balance_usd IS DISTINCT FROM OLD.electronic_initial_balance_usd)
            OR (OLD.electronic_initial_balance_cdf IS NOT NULL AND NEW.electronic_initial_balance_cdf IS DISTINCT FROM OLD.electronic_initial_balance_cdf)
          THEN
            RAISE EXCEPTION 'Initial operator amounts can only be set once' USING ERRCODE = '23514';
          END IF;

          IF OLD.real_initial_cash_usd IS NULL AND NEW.real_initial_cash_usd IS NOT NULL THEN
            NEW.real_actual_cash_usd := NEW.real_initial_cash_usd;
            NEW.real_actual_cash_cdf := NEW.real_initial_cash_cdf;
          END IF;

          IF OLD.electronic_initial_balance_usd IS NULL AND NEW.electronic_initial_balance_usd IS NOT NULL THEN
            NEW.electronic_actual_balance_usd := NEW.electronic_initial_balance_usd;
            NEW.electronic_actual_balance_cdf := NEW.electronic_initial_balance_cdf;
          END IF;
        END IF;

        RETURN NEW;
      END;
      $function$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`
      CREATE TRIGGER "TRG_initialize_operator_money"
      BEFORE INSERT OR UPDATE ON "operators"
      FOR EACH ROW EXECUTE FUNCTION "initialize_operator_money"()
    `);

    await queryRunner.query(`CREATE TYPE "adjustment_target" AS ENUM ('realActualCash', 'electronicActualBalance')`);
    await queryRunner.query(`CREATE TYPE "adjustment_type" AS ENUM ('positive', 'negative')`);
    await queryRunner.query(`CREATE TYPE "adjustment_currency" AS ENUM ('USD', 'CDF')`);

    await queryRunner.query(`CREATE TABLE "money_adjustments" (
      "id" uuid NOT NULL,
      "operator_id" uuid NOT NULL,
      "user_id" uuid NOT NULL,
      "target" "adjustment_target" NOT NULL,
      "adjustment_type" "adjustment_type" NOT NULL,
      "adjustment_amount" numeric(14,2) NOT NULL,
      "currency" "adjustment_currency" NOT NULL,
      "amount_before_adjustment" numeric(14,2) NOT NULL,
      "amount_after_adjustment" numeric(14,2) NOT NULL,
      "created_at" timestamptz NOT NULL DEFAULT now(),

      CONSTRAINT "PK_money_adjustments" PRIMARY KEY ("id"),
      CONSTRAINT "FK_money_adjustments_operator" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE RESTRICT,
      CONSTRAINT "FK_money_adjustments_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT,
      CONSTRAINT "CHK_money_adjustments_amounts" CHECK (
        "adjustment_amount" BETWEEN 0.01 AND 999999999999.99
        AND "amount_before_adjustment" BETWEEN 0 AND 999999999999.99
        AND "amount_after_adjustment" BETWEEN 0 AND 999999999999.99
      ),
      CONSTRAINT "CHK_money_adjustments_arithmetic" CHECK (
        "amount_after_adjustment" = "amount_before_adjustment" +
        CASE WHEN "adjustment_type" = 'positive' THEN "adjustment_amount" ELSE -"adjustment_amount" END
      )
    )`);

    await queryRunner.query(`
      CREATE INDEX "IDX_money_adjustments_operator_created" ON "money_adjustments" ("operator_id", "created_at")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "money_adjustments"`);
    await queryRunner.query(`DROP TYPE "adjustment_currency"`);
    await queryRunner.query(`DROP TYPE "adjustment_type"`);
    await queryRunner.query(`DROP TYPE "adjustment_target"`);

    await queryRunner.query(`DROP TRIGGER "TRG_initialize_operator_money" ON "operators"`);
    await queryRunner.query(`DROP FUNCTION "initialize_operator_money"()`);

    await queryRunner.query(`ALTER TABLE "operators"
      DROP CONSTRAINT "CHK_operators_uninitialized_actual",
      DROP CONSTRAINT "CHK_operators_initial_balance_pair",
      DROP CONSTRAINT "CHK_operators_initial_cash_pair",
      DROP CONSTRAINT "CHK_operators_money_range"
    `);

    for (const column of [
      'real_initial_cash_usd',
      'real_initial_cash_cdf',
      'electronic_initial_balance_usd',
      'electronic_initial_balance_cdf',
    ]) {
      await queryRunner.query(`UPDATE "operators" SET "${column}" = 0 WHERE "${column}" IS NULL`);
      await queryRunner.query(`ALTER TABLE "operators" ALTER COLUMN "${column}" SET NOT NULL, ALTER COLUMN "${column}" SET DEFAULT 0`);
    }
  }
}
