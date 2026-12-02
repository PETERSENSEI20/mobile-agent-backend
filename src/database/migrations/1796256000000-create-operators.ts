import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateOperators1796256000000 implements MigrationInterface {
  name = 'CreateOperators1796256000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // Existing privileged users need an explicit business-approved backfill.
    const [{ count }] = await queryRunner.query(`SELECT count(*)::int AS count FROM "users" WHERE "role" IN ('admin', 'agent')`);
    if (count > 0) throw new Error('Existing admin/agent users need an operator backfill before this migration. Do not run until a custom backfill is supplied.');
    await queryRunner.query(`CREATE TABLE "operators" (
      "id" uuid NOT NULL,
      "name" varchar(120) NOT NULL,
      "country" varchar(100) NOT NULL,
      "specific_numbers" text[] NOT NULL,
      "real_initial_cash_usd" numeric(14,2) NOT NULL DEFAULT 0,
      "real_initial_cash_cdf" numeric(14,2) NOT NULL DEFAULT 0,
      "real_actual_cash_usd" numeric(14,2) NOT NULL DEFAULT 0,
      "real_actual_cash_cdf" numeric(14,2) NOT NULL DEFAULT 0,
      "electronic_initial_balance_usd" numeric(14,2) NOT NULL DEFAULT 0,
      "electronic_initial_balance_cdf" numeric(14,2) NOT NULL DEFAULT 0,
      "electronic_actual_balance_usd" numeric(14,2) NOT NULL DEFAULT 0,
      "electronic_actual_balance_cdf" numeric(14,2) NOT NULL DEFAULT 0,
      "created_at" timestamptz NOT NULL DEFAULT now(),
      "updated_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_operators" PRIMARY KEY ("id")
    )`);
    await queryRunner.query(`ALTER TABLE "users" ADD "operator_id" uuid`);
    await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "FK_users_operator" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE RESTRICT`);
    await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "CHK_users_operator_required" CHECK ("role" NOT IN ('admin', 'agent') OR "operator_id" IS NOT NULL)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "CHK_users_operator_required"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_users_operator"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "operator_id"`);
    await queryRunner.query(`DROP TABLE "operators"`);
  }
}
