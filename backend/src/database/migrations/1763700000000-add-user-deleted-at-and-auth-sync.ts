import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserDeletedAtAndAuthSync1763700000000 implements MigrationInterface {
  name = 'AddUserDeletedAtAndAuthSync1763700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMPTZ
    `);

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

              UPDATE public.mechanics
              SET
                is_online = false,
                bio = NULL,
                workshop_address = NULL,
                national_id = NULL,
                updated_at = NOW()
              WHERE user_id = OLD.id;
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
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM information_schema.tables
          WHERE table_schema = 'auth' AND table_name = 'users'
        ) THEN
          DROP TRIGGER IF EXISTS trg_mistri_auth_user_delete_sync ON auth.users;
        END IF;
      EXCEPTION
        WHEN undefined_table OR invalid_schema_name OR insufficient_privilege THEN
          NULL;
      END;
      $$
    `);
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS trg_mistri_public_user_delete_sync ON public.users
    `);
    await queryRunner.query(`
      DROP FUNCTION IF EXISTS public.mistri_sync_auth_user_delete_to_public()
    `);
    await queryRunner.query(`
      DROP FUNCTION IF EXISTS public.mistri_sync_public_user_delete_to_auth()
    `);
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "deleted_at"
    `);
  }
}
