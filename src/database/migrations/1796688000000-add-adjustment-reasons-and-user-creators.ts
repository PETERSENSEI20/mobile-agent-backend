import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAdjustmentReasonsAndUserCreators1796688000000 implements MigrationInterface {
  name = 'AddAdjustmentReasonsAndUserCreators1796688000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // Legacy reasons/creators remain unknown rather than fabricated.
    await queryRunner.query(`ALTER TABLE "money_adjustments" ADD "reason" varchar(1000)`);
    await queryRunner.query(`ALTER TABLE "users" ADD "created_by_id" uuid,
      ADD CONSTRAINT "FK_users_creator" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT`);
    await queryRunner.query(`CREATE INDEX "IDX_users_creator" ON "users" ("created_by_id")`);
    await queryRunner.query(`CREATE FUNCTION "require_adjustment_reason"() RETURNS trigger AS $function$
      BEGIN
        IF NEW.reason IS NULL OR btrim(NEW.reason) = '' THEN
          RAISE EXCEPTION 'Adjustment reason is required' USING ERRCODE = '23514';
        END IF;
        NEW.reason := btrim(NEW.reason);
        RETURN NEW;
      END;
      $function$ LANGUAGE plpgsql`);
    await queryRunner.query(`CREATE TRIGGER "TRG_require_adjustment_reason" BEFORE INSERT ON "money_adjustments"
      FOR EACH ROW EXECUTE FUNCTION "require_adjustment_reason"()`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER "TRG_require_adjustment_reason" ON "money_adjustments"`);
    await queryRunner.query(`DROP FUNCTION "require_adjustment_reason"()`);
    await queryRunner.query(`ALTER TABLE "money_adjustments" DROP COLUMN "reason"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "created_by_id"`);
  }
}
