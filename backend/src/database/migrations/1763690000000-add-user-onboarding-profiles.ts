import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserOnboardingProfiles1763690000000 implements MigrationInterface {
  async up(db: QueryRunner): Promise<void> {
    await db.query(`
      ALTER TABLE "users"
        ADD COLUMN IF NOT EXISTS "full_name" varchar(120),
        ADD COLUMN IF NOT EXISTS "city_area" varchar(120),
        ADD COLUMN IF NOT EXISTS "onboarding_completed" boolean NOT NULL DEFAULT true;

      ALTER TABLE "users"
        ALTER COLUMN "onboarding_completed" SET DEFAULT false;

      ALTER TABLE "mechanics"
        ADD COLUMN IF NOT EXISTS "workshop_address" varchar(240),
        ADD COLUMN IF NOT EXISTS "national_id" varchar(60),
        ADD COLUMN IF NOT EXISTS "experience_years" integer;

      ALTER TABLE "job_push_deliveries"
        ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'status';
    `);
  }

  async down(db: QueryRunner): Promise<void> {
    await db.query(`
      ALTER TABLE "job_push_deliveries"
        DROP COLUMN IF EXISTS "kind";

      ALTER TABLE "mechanics"
        DROP COLUMN IF EXISTS "experience_years",
        DROP COLUMN IF EXISTS "national_id",
        DROP COLUMN IF EXISTS "workshop_address";

      ALTER TABLE "users"
        DROP COLUMN IF EXISTS "onboarding_completed",
        DROP COLUMN IF EXISTS "city_area",
        DROP COLUMN IF EXISTS "full_name";
    `);
  }
}
