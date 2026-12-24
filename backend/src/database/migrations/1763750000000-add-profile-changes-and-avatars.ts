import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Name and phone changes wait for a staff decision; `users` keeps the approved
 * values until then. Profile pictures are small JPEGs stored beside the account
 * so that deleting the account also deletes the picture.
 */
export class AddProfileChangesAndAvatars1763750000000 implements MigrationInterface {
  name = 'AddProfileChangesAndAvatars1763750000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE profile_change_requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        full_name varchar(120),
        phone varchar(32),
        status text NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending','approved','rejected','superseded')),
        created_at timestamptz NOT NULL DEFAULT now(),
        decided_at timestamptz,
        CHECK (full_name IS NOT NULL OR phone IS NOT NULL)
      );
      CREATE UNIQUE INDEX one_pending_profile_change ON profile_change_requests(user_id)
        WHERE status = 'pending';
      CREATE INDEX profile_change_requests_queue ON profile_change_requests(status, id);
      CREATE INDEX profile_change_requests_user ON profile_change_requests(user_id, created_at DESC);
      CREATE TABLE user_avatars (
        user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        image bytea NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 65536),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE profile_change_requests ENABLE ROW LEVEL SECURITY;
      ALTER TABLE user_avatars ENABLE ROW LEVEL SECURITY;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE user_avatars, profile_change_requests');
  }
}
