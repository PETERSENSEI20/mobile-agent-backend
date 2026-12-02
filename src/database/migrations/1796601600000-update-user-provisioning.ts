import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpdateUserProvisioning1796601600000 implements MigrationInterface {
  name = 'UpdateUserProvisioning1796601600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users" ADD "country_number_prefix" varchar(4) NOT NULL DEFAULT '+243'
    `);

    const clean = `regexp_replace(btrim(u."phone_number"), '[[:space:]()-]', '', 'g')`;
    const national = `CASE
      WHEN ${clean} ~ '^[+]243[0-9]{9}$' THEN substring(${clean} FROM 5)
      WHEN ${clean} ~ '^0[0-9]{9}$' THEN substring(${clean} FROM 2)
      ELSE ${clean}
    END`;

    const [{ count: invalid }] = await queryRunner.query(`
      SELECT count(*)::int AS count FROM "users" u
      WHERE NOT ((${national}) ~ '^[0-9]{9}$')
        OR (u."role" <> 'superAdmin' AND (
          u."operator_id" IS NULL OR NOT EXISTS (
            SELECT 1 FROM "operators" o WHERE o."id" = u."operator_id"
            AND left((${national}), 2) = ANY(o."specific_numbers")
          )
        ))
    `);

    if (invalid > 0) {
      throw new Error('Existing users need valid 9-digit operator-matching phone numbers and operator membership before this migration. Backfill invalid users first.');
    }

    const [{ count: duplicates }] = await queryRunner.query(`
      SELECT count(*)::int AS count FROM (
        SELECT u."country_number_prefix", (${national}) AS national
        FROM "users" u GROUP BY u."country_number_prefix", (${national}) HAVING count(*) > 1
      ) duplicate_numbers
    `);

    if (duplicates > 0) {
      throw new Error('Phone normalization would create duplicate numbers. Resolve duplicate identities before this migration.');
    }

    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "UQ_users_phone_number"`);
    await queryRunner.query(`UPDATE "users" u SET "phone_number" = (${national})`);

    await queryRunner.query(`ALTER TABLE "users"
      ALTER COLUMN "email" DROP NOT NULL,
      ALTER COLUMN "phone_number" TYPE varchar(9),
      DROP CONSTRAINT "CHK_users_operator_required",
      ADD CONSTRAINT "CHK_users_operator_required" CHECK ("role" = 'superAdmin' OR "operator_id" IS NOT NULL),
      ADD CONSTRAINT "UQ_users_country_phone" UNIQUE ("country_number_prefix", "phone_number"),
      ADD CONSTRAINT "CHK_users_phone_format" CHECK (
        "phone_number" ~ '^[0-9]{9}$' AND "country_number_prefix" ~ '^[+][1-9][0-9]{0,2}$'
      )
    `);

    await queryRunner.query(`
      CREATE FUNCTION "validate_user_operator_phone"() RETURNS trigger AS $function$
      DECLARE
        prefixes text[];
      BEGIN
        IF NEW.role = 'superAdmin' THEN
          RETURN NEW;
        END IF;

        SELECT "specific_numbers" INTO prefixes FROM "operators" WHERE "id" = NEW.operator_id FOR SHARE;

        IF prefixes IS NULL OR NOT (left(NEW.phone_number, 2) = ANY(prefixes)) THEN
          RAISE EXCEPTION 'Phone number must match operator specific numbers'
            USING ERRCODE = '23514', CONSTRAINT = 'CHK_users_operator_phone';
        END IF;

        RETURN NEW;
      END;
      $function$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`
      CREATE TRIGGER "TRG_validate_user_operator_phone"
      BEFORE INSERT OR UPDATE OF "role", "operator_id", "phone_number" ON "users"
      FOR EACH ROW EXECUTE FUNCTION "validate_user_operator_phone"()
    `);

    await queryRunner.query(`
      CREATE FUNCTION "protect_operator_number_prefixes"() RETURNS trigger AS $function$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM "users" WHERE "operator_id" = OLD.id AND "role" <> 'superAdmin'
          AND NOT (left("phone_number", 2) = ANY(NEW.specific_numbers))
        ) THEN
          RAISE EXCEPTION 'Operator specific numbers are still used by existing users'
            USING ERRCODE = '23514', CONSTRAINT = 'CHK_operators_in_use_prefixes';
        END IF;

        RETURN NEW;
      END;
      $function$ LANGUAGE plpgsql
    `);

    await queryRunner.query(`
      CREATE TRIGGER "TRG_protect_operator_number_prefixes"
      BEFORE UPDATE OF "specific_numbers" ON "operators"
      FOR EACH ROW EXECUTE FUNCTION "protect_operator_number_prefixes"()
    `);

    // Password hashes are preserved. Only newly provisioned users receive 000000.
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(`SELECT count(*)::int AS count FROM "users"
      WHERE "email" IS NULL OR "country_number_prefix" <> '+243'
      OR "phone_number" IN (SELECT "phone_number" FROM "users" GROUP BY "phone_number" HAVING count(*) > 1)
    `);

    if (count > 0) {
      throw new Error('Cannot revert while emails are missing or phone identities cannot fit the old schema');
    }

    await queryRunner.query(`DROP TRIGGER "TRG_protect_operator_number_prefixes" ON "operators"`);
    await queryRunner.query(`DROP FUNCTION "protect_operator_number_prefixes"()`);
    await queryRunner.query(`DROP TRIGGER "TRG_validate_user_operator_phone" ON "users"`);
    await queryRunner.query(`DROP FUNCTION "validate_user_operator_phone"()`);

    await queryRunner.query(`ALTER TABLE "users"
      DROP CONSTRAINT "CHK_users_phone_format",
      DROP CONSTRAINT "UQ_users_country_phone",
      DROP CONSTRAINT "CHK_users_operator_required",
      ADD CONSTRAINT "CHK_users_operator_required" CHECK ("role" NOT IN ('admin', 'agent') OR "operator_id" IS NOT NULL),
      ALTER COLUMN "email" SET NOT NULL,
      ALTER COLUMN "phone_number" TYPE varchar(100),
      ADD CONSTRAINT "UQ_users_phone_number" UNIQUE ("phone_number"),
      DROP COLUMN "country_number_prefix"
    `);
  }
}
