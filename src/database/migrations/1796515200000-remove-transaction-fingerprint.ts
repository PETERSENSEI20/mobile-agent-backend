import { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveTransactionFingerprint1796515200000 implements MigrationInterface {
  name = 'RemoveTransactionFingerprint1796515200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "transactions" DROP COLUMN "request_fingerprint"`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Removed values cannot be restored. Empty legacy fingerprints reject old retries safely.
    await queryRunner.query(`
      ALTER TABLE "transactions" ADD "request_fingerprint" varchar(64) NOT NULL DEFAULT ''
    `);

    await queryRunner.query(`
      ALTER TABLE "transactions" ALTER COLUMN "request_fingerprint" DROP DEFAULT
    `);
  }
}
