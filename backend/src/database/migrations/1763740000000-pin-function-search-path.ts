import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Supabase's security advisor flags trigger functions whose search_path follows
 * the caller's role (lint 0011, function_search_path_mutable). A caller who can
 * put objects earlier on the path could then shadow the tables or functions
 * these triggers use. Pin every flagged function to `public` plus `extensions`,
 * where Supabase installs PostGIS and uuid-ossp; Postgres skips a schema that
 * does not exist, so the same setting works on plain local databases.
 */
const TRIGGER_FUNCTIONS = [
  'audit_finance_decision',
  'clear_staff_scopes',
  'immutable_finance_record',
  'post_wallet_entry',
  'preserve_quote',
  'preserve_wallet_topup',
  'queue_job_status',
  'queue_quote_update',
  'settle_job_transition',
] as const;

export class PinFunctionSearchPath1763740000000 implements MigrationInterface {
  name = 'PinFunctionSearchPath1763740000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const fn of TRIGGER_FUNCTIONS) {
      await queryRunner.query(`ALTER FUNCTION public.${fn}() SET search_path = public, extensions`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const fn of TRIGGER_FUNCTIONS) {
      await queryRunner.query(`ALTER FUNCTION public.${fn}() RESET search_path`);
    }
  }
}
