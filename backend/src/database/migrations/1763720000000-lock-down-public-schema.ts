import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Supabase exposes every table in `public` through PostgREST to the `anon` and
 * `authenticated` roles, and the mobile app ships the publishable (anon) key.
 * Earlier migrations never enabled RLS on `vehicles`, `service_requests` or
 * `typeorm_migrations`, so any signed-in app user could read or rewrite them
 * directly (for example, marking jobs paid or reading every pickup location).
 *
 * Mistri clients only talk to the NestJS API, which connects as the table owner
 * (owners bypass RLS), so this migration:
 *   1. enables RLS (with no policies => deny-all) on every table in `public`;
 *   2. revokes all table, sequence and function privileges from the Supabase
 *      client roles, and stops future objects from inheriting them.
 * Both steps are no-ops on plain Postgres where those roles do not exist.
 */
export class LockDownPublicSchema1763720000000 implements MigrationInterface {
  name = 'LockDownPublicSchema1763720000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE
        tbl record;
        client_role text;
      BEGIN
        FOR tbl IN
          SELECT c.relname
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public'
            AND c.relkind IN ('r', 'p')
            AND NOT c.relrowsecurity
            -- PostGIS-owned catalog table; it is not owned by the migration role.
            AND c.relname <> 'spatial_ref_sys'
        LOOP
          EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl.relname);
        END LOOP;

        FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
            EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', client_role);
            EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', client_role);
            EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', client_role);
            EXECUTE format(
              'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I',
              client_role
            );
            EXECUTE format(
              'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I',
              client_role
            );
            EXECUTE format(
              'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I',
              client_role
            );
          END IF;
        END LOOP;
      END;
      $$
    `);

    // SECURITY DEFINER trigger functions must never be callable by clients.
    await queryRunner.query(`
      REVOKE ALL ON FUNCTION public.mistri_sync_public_user_delete_to_auth() FROM PUBLIC;
      REVOKE ALL ON FUNCTION public.mistri_sync_auth_user_delete_to_public() FROM PUBLIC;
    `);
  }

  public async down(): Promise<void> {
    // Intentionally irreversible: re-granting client roles would re-open direct
    // PostgREST access to customer locations, jobs and wallets.
  }
}
