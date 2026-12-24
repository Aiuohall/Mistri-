import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Customers can now cancel after a mechanic accepts, so the mechanic needs a push too. */
export class NotifyMechanicOnCancellation1763760000000 implements MigrationInterface {
  name = 'NotifyMechanicOnCancellation1763760000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.queue_job_status() RETURNS trigger LANGUAGE plpgsql
      SET search_path = public, extensions AS $$
      BEGIN
        IF OLD.status IS DISTINCT FROM NEW.status THEN
          INSERT INTO job_outbox(request_id, recipient_id, kind, notify)
          VALUES (NEW.id, NEW.customer_id, 'status', NEW.status NOT IN ('paid','cancelled'));
          IF NEW.mechanic_id IS NOT NULL THEN
            INSERT INTO job_outbox(request_id, recipient_id, kind, notify)
            VALUES (NEW.id, NEW.mechanic_id, 'status', NEW.status IN ('assigned','paid','cancelled'));
          END IF;
        END IF;
        RETURN NEW;
      END; $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.queue_job_status() RETURNS trigger LANGUAGE plpgsql
      SET search_path = public, extensions AS $$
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
}
