import type { MigrationInterface, QueryRunner } from 'typeorm';

export class NotifyMechanicOnAssignment1763680000000 implements MigrationInterface {
  async up(db: QueryRunner): Promise<void> {
    await db.query(`
      CREATE OR REPLACE FUNCTION queue_job_status() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status IS DISTINCT FROM NEW.status THEN
          INSERT INTO job_outbox(request_id, recipient_id, kind, notify)
          VALUES (NEW.id, NEW.customer_id, 'status', NEW.status NOT IN ('paid','cancelled'));
          IF NEW.mechanic_id IS NOT NULL THEN
            INSERT INTO job_outbox(request_id, recipient_id, kind, notify)
            VALUES (NEW.id, NEW.mechanic_id, 'status', NEW.status IN ('assigned','paid'));
          END IF;
        END IF;
        RETURN NEW;
      END; $$;
    `);
  }

  async down(db: QueryRunner): Promise<void> {
    await db.query(`
      CREATE OR REPLACE FUNCTION queue_job_status() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status IS DISTINCT FROM NEW.status THEN
          INSERT INTO job_outbox(request_id, recipient_id, kind, notify)
          VALUES (NEW.id, NEW.customer_id, 'status', NEW.status NOT IN ('paid','cancelled'));
          IF NEW.mechanic_id IS NOT NULL THEN
            INSERT INTO job_outbox(request_id, recipient_id, kind, notify)
            VALUES (NEW.id, NEW.mechanic_id, 'status', NEW.status = 'paid');
          END IF;
        END IF;
        RETURN NEW;
      END; $$;
    `);
  }
}
