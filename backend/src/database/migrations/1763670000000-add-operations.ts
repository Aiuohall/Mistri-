import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOperations1763670000000 implements MigrationInterface {
  async up(db: QueryRunner): Promise<void> {
    await db.query(`
      ALTER TABLE users ADD COLUMN staff_scopes text[] NOT NULL DEFAULT '{}'
        CHECK (staff_scopes <@ ARRAY['support','verification','finance']);
      UPDATE users SET staff_scopes=ARRAY['finance'] WHERE role='admin';
      CREATE FUNCTION clear_staff_scopes() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.role <> 'admin' THEN NEW.staff_scopes='{}'; END IF; RETURN NEW; END; $$;
      CREATE TRIGGER clear_staff_on_role_change BEFORE UPDATE OF role,staff_scopes ON users
        FOR EACH ROW EXECUTE FUNCTION clear_staff_scopes();

      ALTER TABLE mechanics ADD COLUMN verification text NOT NULL DEFAULT 'legacy'
        CHECK(verification IN ('legacy','pending','verified','rejected','suspended')),
        ADD COLUMN verification_version integer NOT NULL DEFAULT 0,
        ADD CONSTRAINT mechanic_online_eligibility CHECK (NOT is_online OR verification IN ('legacy','verified'));
      ALTER TABLE mechanics ALTER COLUMN verification SET DEFAULT 'pending';

      CREATE TABLE operations_cases (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL REFERENCES service_requests(id),
        kind text NOT NULL CHECK(kind IN ('dispute','review')), reason text NOT NULL,
        status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','hidden','dismissed')),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX one_open_case_per_kind ON operations_cases(request_id,kind) WHERE status='open';
      CREATE INDEX operations_cases_queue ON operations_cases(kind,status,id);
      CREATE TABLE operations_audit (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, scope text NOT NULL,
        actor_id uuid NOT NULL REFERENCES users(id), subject_id uuid, action text NOT NULL,
        reason text NOT NULL, command_id uuid UNIQUE, expected_version int,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      CREATE INDEX operations_audit_scope ON operations_audit(scope,id DESC);
      CREATE TRIGGER operations_audit_immutable BEFORE UPDATE OR DELETE ON operations_audit
        FOR EACH ROW EXECUTE FUNCTION immutable_finance_record();
      INSERT INTO operations_audit(scope,actor_id,subject_id,action,reason,created_at)
        SELECT 'finance',actor_id,source_id,kind,reason,created_at FROM wallet_audit ORDER BY created_at;
      CREATE FUNCTION audit_finance_decision() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN INSERT INTO operations_audit(scope,actor_id,subject_id,action,reason)
        VALUES('finance',NEW.actor_id,NEW.source_id,NEW.kind,NEW.reason); RETURN NEW; END; $$;
      CREATE TRIGGER operations_finance_history AFTER INSERT ON wallet_audit
        FOR EACH ROW EXECUTE FUNCTION audit_finance_decision();
      ALTER TABLE operations_audit ENABLE ROW LEVEL SECURITY;
      ALTER TABLE operations_cases ENABLE ROW LEVEL SECURITY;
      ALTER TABLE users ENABLE ROW LEVEL SECURITY;
      ALTER TABLE mechanics ENABLE ROW LEVEL SECURITY;
    `);
  }
  async down(db: QueryRunner): Promise<void> {
    await db.query(`
      DO $$ BEGIN IF EXISTS(SELECT FROM operations_audit WHERE scope <> 'finance' OR action LIKE 'read.%')
        OR EXISTS(SELECT FROM operations_cases) OR EXISTS(SELECT FROM mechanics WHERE verification <> 'legacy')
        OR EXISTS(SELECT FROM users WHERE cardinality(staff_scopes)>0 AND staff_scopes<>ARRAY['finance'])
        THEN RAISE EXCEPTION 'Use a forward migration to preserve staff operations records'; END IF; END $$;
      DROP TRIGGER operations_finance_history ON wallet_audit;
      DROP FUNCTION audit_finance_decision();
      DROP TABLE operations_cases,operations_audit;
      ALTER TABLE mechanics DROP COLUMN verification,DROP COLUMN verification_version;
      DROP TRIGGER clear_staff_on_role_change ON users;
      DROP FUNCTION clear_staff_scopes();
      ALTER TABLE users DROP COLUMN staff_scopes;
    `);
  }
}
