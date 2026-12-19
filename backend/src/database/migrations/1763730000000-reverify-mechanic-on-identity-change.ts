import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A verified mechanic could previously replace the national ID that staff checked
 * (via PUT /mechanics/me/profile or by re-running onboarding) and stay verified and
 * online. Enforce re-verification in the database so every write path is covered.
 * A first submission (NULL -> value) is not treated as a change.
 */
export class ReverifyMechanicOnIdentityChange1763730000000 implements MigrationInterface {
  name = 'ReverifyMechanicOnIdentityChange1763730000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION public.mistri_reverify_on_identity_change()
      RETURNS trigger
      LANGUAGE plpgsql
      SET search_path = public
      AS $$
      BEGIN
        IF OLD.national_id IS NOT NULL
          AND NEW.national_id IS DISTINCT FROM OLD.national_id
          AND OLD.verification IN ('verified', 'legacy') THEN
          NEW.verification := 'pending';
          NEW.verification_version := OLD.verification_version + 1;
          NEW.is_online := false;
          NEW.current_location := NULL;
          NEW.location_updated_at := NULL;
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS trg_mistri_reverify_on_identity_change ON public.mechanics;
      CREATE TRIGGER trg_mistri_reverify_on_identity_change
      BEFORE UPDATE OF national_id ON public.mechanics
      FOR EACH ROW
      EXECUTE FUNCTION public.mistri_reverify_on_identity_change();
      REVOKE ALL ON FUNCTION public.mistri_reverify_on_identity_change() FROM PUBLIC;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS trg_mistri_reverify_on_identity_change ON public.mechanics;
      DROP FUNCTION IF EXISTS public.mistri_reverify_on_identity_change();
    `);
  }
}
