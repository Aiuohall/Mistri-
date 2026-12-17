import type { MigrationInterface, QueryRunner } from 'typeorm';

export class EnablePermanentUserDeletion1763710000000 implements MigrationInterface {
  name = 'EnablePermanentUserDeletion1763710000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "deleted_auth_users" (
        "user_id" uuid NOT NULL,
        "deleted_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_deleted_auth_users_user_id" PRIMARY KEY ("user_id")
      )
    `);
    await queryRunner.query(`ALTER TABLE "deleted_auth_users" ENABLE ROW LEVEL SECURITY`);

    await queryRunner.query(`
      ALTER TABLE "service_requests"
        DROP CONSTRAINT IF EXISTS "FK_service_requests_customer_id",
        DROP CONSTRAINT IF EXISTS "FK_service_requests_vehicle_id",
        DROP CONSTRAINT IF EXISTS "FK_service_requests_mechanic_id",
        ADD CONSTRAINT "FK_service_requests_customer_id"
          FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE CASCADE,
        ADD CONSTRAINT "FK_service_requests_vehicle_id"
          FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE,
        ADD CONSTRAINT "FK_service_requests_mechanic_id"
          FOREIGN KEY ("mechanic_id") REFERENCES "users"("id") ON DELETE CASCADE
    `);

    await queryRunner.query(`
      ALTER TABLE "operations_cases"
        DROP CONSTRAINT IF EXISTS "operations_cases_request_id_fkey",
        ADD CONSTRAINT "operations_cases_request_id_fkey"
          FOREIGN KEY ("request_id") REFERENCES "service_requests"("id") ON DELETE CASCADE
    `);

    await queryRunner.query(`
      ALTER TABLE "commission_holds"
        DROP CONSTRAINT IF EXISTS "commission_holds_request_id_fkey",
        DROP CONSTRAINT IF EXISTS "commission_holds_mechanic_id_fkey",
        ADD CONSTRAINT "commission_holds_request_id_fkey"
          FOREIGN KEY ("request_id") REFERENCES "service_requests"("id") ON DELETE CASCADE,
        ADD CONSTRAINT "commission_holds_mechanic_id_fkey"
          FOREIGN KEY ("mechanic_id") REFERENCES "wallets"("mechanic_id") ON DELETE CASCADE
    `);

    await queryRunner.query(`
      ALTER TABLE "wallets"
        DROP CONSTRAINT IF EXISTS "wallets_mechanic_id_fkey",
        ADD CONSTRAINT "wallets_mechanic_id_fkey"
          FOREIGN KEY ("mechanic_id") REFERENCES "users"("id") ON DELETE CASCADE
    `);

    await queryRunner.query(`
      DO $$
      DECLARE
        fk record;
      BEGIN
        FOR fk IN
          SELECT c.conname, c.conrelid::regclass AS tbl
          FROM pg_constraint c
          WHERE c.contype = 'f'
            AND c.conrelid IN (
              'public.job_quotes'::regclass,
              'public.wallet_topups'::regclass,
              'public.wallet_entries'::regclass,
              'public.wallet_audit'::regclass,
              'public.operations_audit'::regclass
            )
        LOOP
          EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I', fk.tbl, fk.conname);
        END LOOP;
      END;
      $$
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.mistri_sync_public_user_delete_to_auth()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, auth
      AS $$
      BEGIN
        INSERT INTO public.deleted_auth_users (user_id, deleted_at)
        VALUES (OLD.id, NOW())
        ON CONFLICT (user_id) DO UPDATE SET deleted_at = EXCLUDED.deleted_at;

        IF COALESCE(current_setting('mistri.syncing_user_delete', true), '') <> '1' THEN
          BEGIN
            PERFORM set_config('mistri.syncing_user_delete', '1', true);
            BEGIN
              DELETE FROM auth.sessions WHERE user_id = OLD.id;
            EXCEPTION
              WHEN undefined_table OR invalid_schema_name OR insufficient_privilege THEN
                NULL;
            END;
            DELETE FROM auth.users WHERE id = OLD.id;
            PERFORM set_config('mistri.syncing_user_delete', '', true);
          EXCEPTION
            WHEN undefined_table OR invalid_schema_name OR insufficient_privilege THEN
              PERFORM set_config('mistri.syncing_user_delete', '', true);
            WHEN OTHERS THEN
              PERFORM set_config('mistri.syncing_user_delete', '', true);
              RAISE;
          END;
        END IF;

        RETURN OLD;
      END;
      $$
    `);

    await queryRunner.query(`
      DROP TRIGGER IF EXISTS trg_mistri_public_user_delete_sync ON public.users;
      CREATE TRIGGER trg_mistri_public_user_delete_sync
      AFTER DELETE ON public.users
      FOR EACH ROW
      EXECUTE FUNCTION public.mistri_sync_public_user_delete_to_auth()
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.mistri_sync_auth_user_delete_to_public()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, auth
      AS $$
      BEGIN
        INSERT INTO public.deleted_auth_users (user_id, deleted_at)
        VALUES (OLD.id, NOW())
        ON CONFLICT (user_id) DO UPDATE SET deleted_at = EXCLUDED.deleted_at;

        IF COALESCE(current_setting('mistri.syncing_user_delete', true), '') <> '1' THEN
          BEGIN
            PERFORM set_config('mistri.syncing_user_delete', '1', true);
            DELETE FROM public.users WHERE id = OLD.id;
            PERFORM set_config('mistri.syncing_user_delete', '', true);
          EXCEPTION
            WHEN OTHERS THEN
              PERFORM set_config('mistri.syncing_user_delete', '', true);
              RAISE;
          END;
        END IF;

        RETURN OLD;
      END;
      $$
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM information_schema.tables
          WHERE table_schema = 'auth' AND table_name = 'users'
        ) THEN
          DROP TRIGGER IF EXISTS trg_mistri_auth_user_delete_sync ON auth.users;
          CREATE TRIGGER trg_mistri_auth_user_delete_sync
          AFTER DELETE ON auth.users
          FOR EACH ROW
          EXECUTE FUNCTION public.mistri_sync_auth_user_delete_to_public();
        END IF;
      EXCEPTION
        WHEN undefined_table OR invalid_schema_name OR insufficient_privilege THEN
          NULL;
      END;
      $$
    `);

    await queryRunner.query(`
      INSERT INTO public.deleted_auth_users (user_id, deleted_at)
      SELECT id, COALESCE(deleted_at, NOW())
      FROM public.users
      WHERE deleted_at IS NOT NULL
      ON CONFLICT (user_id) DO NOTHING
    `);

    await queryRunner.query(`DELETE FROM public.users WHERE deleted_at IS NOT NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.mistri_sync_public_user_delete_to_auth()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, auth
      AS $$
      BEGIN
        IF pg_trigger_depth() = 1 THEN
          BEGIN
            DELETE FROM auth.users WHERE id = OLD.id;
          EXCEPTION
            WHEN undefined_table OR invalid_schema_name OR insufficient_privilege THEN
              NULL;
          END;
        END IF;
        RETURN OLD;
      END;
      $$
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.mistri_sync_auth_user_delete_to_public()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, auth
      AS $$
      BEGIN
        IF pg_trigger_depth() = 1 THEN
          BEGIN
            DELETE FROM public.users WHERE id = OLD.id;
          EXCEPTION
            WHEN foreign_key_violation THEN
              UPDATE public.users
              SET
                email = NULL,
                phone = NULL,
                full_name = NULL,
                city_area = NULL,
                onboarding_completed = false,
                deleted_at = COALESCE(deleted_at, NOW()),
                updated_at = NOW()
              WHERE id = OLD.id;
          END;
        END IF;
        RETURN OLD;
      END;
      $$
    `);

    await queryRunner.query(`
      ALTER TABLE "operations_audit"
        ADD CONSTRAINT "operations_audit_actor_id_fkey"
          FOREIGN KEY ("actor_id") REFERENCES "users"("id")
    `);

    await queryRunner.query(`
      ALTER TABLE "wallet_audit"
        ADD CONSTRAINT "wallet_audit_actor_id_fkey"
          FOREIGN KEY ("actor_id") REFERENCES "users"("id")
    `);

    await queryRunner.query(`
      ALTER TABLE "wallet_entries"
        ADD CONSTRAINT "wallet_entries_mechanic_id_fkey"
          FOREIGN KEY ("mechanic_id") REFERENCES "wallets"("mechanic_id")
    `);

    await queryRunner.query(`
      ALTER TABLE "wallet_topups"
        ADD CONSTRAINT "wallet_topups_mechanic_id_fkey"
          FOREIGN KEY ("mechanic_id") REFERENCES "users"("id")
    `);

    await queryRunner.query(`
      ALTER TABLE "job_quotes"
        ADD CONSTRAINT "job_quotes_request_id_fkey"
          FOREIGN KEY ("request_id") REFERENCES "service_requests"("id")
    `);

    await queryRunner.query(`
      ALTER TABLE "wallets"
        DROP CONSTRAINT IF EXISTS "wallets_mechanic_id_fkey",
        ADD CONSTRAINT "wallets_mechanic_id_fkey"
          FOREIGN KEY ("mechanic_id") REFERENCES "users"("id")
    `);

    await queryRunner.query(`
      ALTER TABLE "commission_holds"
        DROP CONSTRAINT IF EXISTS "commission_holds_request_id_fkey",
        DROP CONSTRAINT IF EXISTS "commission_holds_mechanic_id_fkey",
        ADD CONSTRAINT "commission_holds_request_id_fkey"
          FOREIGN KEY ("request_id") REFERENCES "service_requests"("id"),
        ADD CONSTRAINT "commission_holds_mechanic_id_fkey"
          FOREIGN KEY ("mechanic_id") REFERENCES "wallets"("mechanic_id")
    `);

    await queryRunner.query(`
      ALTER TABLE "operations_cases"
        DROP CONSTRAINT IF EXISTS "operations_cases_request_id_fkey",
        ADD CONSTRAINT "operations_cases_request_id_fkey"
          FOREIGN KEY ("request_id") REFERENCES "service_requests"("id")
    `);

    await queryRunner.query(`
      ALTER TABLE "service_requests"
        DROP CONSTRAINT IF EXISTS "FK_service_requests_customer_id",
        DROP CONSTRAINT IF EXISTS "FK_service_requests_vehicle_id",
        DROP CONSTRAINT IF EXISTS "FK_service_requests_mechanic_id",
        ADD CONSTRAINT "FK_service_requests_customer_id"
          FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "FK_service_requests_vehicle_id"
          FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT,
        ADD CONSTRAINT "FK_service_requests_mechanic_id"
          FOREIGN KEY ("mechanic_id") REFERENCES "users"("id") ON DELETE RESTRICT
    `);

    await queryRunner.query(`DROP TABLE IF EXISTS "deleted_auth_users"`);
  }
}
