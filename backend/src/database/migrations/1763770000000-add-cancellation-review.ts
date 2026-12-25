import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Records why and when a job was cancelled, and lets support staff review suspicious ones. */
export class AddCancellationReview1763770000000 implements MigrationInterface {
  name = 'AddCancellationReview1763770000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE service_requests
        ADD COLUMN cancelled_from text,
        ADD COLUMN cancel_reason text CHECK (cancel_reason IN
          ('mechanic_asked','taking_too_long','price_too_high','no_longer_needed','other'));
      ALTER TABLE operations_cases DROP CONSTRAINT operations_cases_kind_check;
      ALTER TABLE operations_cases ADD CONSTRAINT operations_cases_kind_check
        CHECK (kind IN ('dispute','review','cancellation'));
      CREATE INDEX service_requests_vehicle_created
        ON service_requests(vehicle_id, created_at DESC);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN IF EXISTS(SELECT FROM operations_cases WHERE kind = 'cancellation')
        THEN RAISE EXCEPTION 'Use a forward migration to preserve cancellation reviews'; END IF; END $$;
      DROP INDEX service_requests_vehicle_created;
      ALTER TABLE operations_cases DROP CONSTRAINT operations_cases_kind_check;
      ALTER TABLE operations_cases ADD CONSTRAINT operations_cases_kind_check
        CHECK (kind IN ('dispute','review'));
      ALTER TABLE service_requests DROP COLUMN cancelled_from, DROP COLUMN cancel_reason;
    `);
  }
}
