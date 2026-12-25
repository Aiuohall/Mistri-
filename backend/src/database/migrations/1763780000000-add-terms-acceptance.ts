import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Records which version of the terms a user agreed to, and when. */
export class AddTermsAcceptance1763780000000 implements MigrationInterface {
  name = 'AddTermsAcceptance1763780000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE users
        ADD COLUMN terms_version varchar(20),
        ADD COLUMN terms_accepted_at timestamptz,
        ADD CONSTRAINT users_terms_acceptance_complete
          CHECK ((terms_version IS NULL) = (terms_accepted_at IS NULL))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN IF EXISTS(SELECT FROM users WHERE terms_version IS NOT NULL)
        THEN RAISE EXCEPTION 'Use a forward migration to preserve terms acceptance'; END IF; END $$;
      ALTER TABLE users DROP COLUMN terms_version, DROP COLUMN terms_accepted_at;
    `);
  }
}
