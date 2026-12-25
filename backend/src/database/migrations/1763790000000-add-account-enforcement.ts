import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Lets support ban accounts and record penalties, and lets old staff page-view logs be cleaned up. */
export class AddAccountEnforcement1763790000000 implements MigrationInterface {
  name = 'AddAccountEnforcement1763790000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE users
        ADD COLUMN banned_at timestamptz,
        ADD COLUMN ban_reason text,
        ADD CONSTRAINT users_ban_has_reason CHECK ((banned_at IS NULL) = (ban_reason IS NULL));
      CREATE INDEX users_banned ON users(id) WHERE banned_at IS NOT NULL;

      CREATE TABLE account_penalties (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount int NOT NULL CHECK (amount BETWEEN 100 AND 10000000),
        reason text NOT NULL,
        status text NOT NULL DEFAULT 'due' CHECK (status IN ('due','paid','waived')),
        created_at timestamptz NOT NULL DEFAULT now(),
        closed_at timestamptz,
        CHECK ((status = 'due') = (closed_at IS NULL))
      );
      CREATE INDEX account_penalties_user ON account_penalties(user_id, created_at DESC);
      ALTER TABLE account_penalties ENABLE ROW LEVEL SECURITY;

      CREATE INDEX service_requests_recent ON service_requests(created_at DESC, id DESC);

      CREATE FUNCTION preserve_operations_audit() RETURNS trigger LANGUAGE plpgsql
        SET search_path = pg_catalog, public AS $$
      BEGIN
        IF TG_OP = 'DELETE' AND OLD.action LIKE 'read.%'
          AND OLD.created_at < now() - interval '90 days' THEN RETURN OLD; END IF;
        RAISE EXCEPTION 'Staff decision history is immutable';
      END; $$;
      DROP TRIGGER operations_audit_immutable ON operations_audit;
      CREATE TRIGGER operations_audit_immutable BEFORE UPDATE OR DELETE ON operations_audit
        FOR EACH ROW EXECUTE FUNCTION preserve_operations_audit();
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN IF EXISTS(SELECT FROM account_penalties)
        OR EXISTS(SELECT FROM users WHERE banned_at IS NOT NULL)
        THEN RAISE EXCEPTION 'Use a forward migration to preserve bans and penalties'; END IF; END $$;
      DROP TRIGGER operations_audit_immutable ON operations_audit;
      CREATE TRIGGER operations_audit_immutable BEFORE UPDATE OR DELETE ON operations_audit
        FOR EACH ROW EXECUTE FUNCTION immutable_finance_record();
      DROP FUNCTION preserve_operations_audit();
      DROP INDEX service_requests_recent;
      DROP TABLE account_penalties;
      DROP INDEX users_banned;
      ALTER TABLE users DROP COLUMN banned_at, DROP COLUMN ban_reason;
    `);
  }
}
