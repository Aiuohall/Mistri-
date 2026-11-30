import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PreserveWalletTopups1763660000000 implements MigrationInterface {
  async up(db: QueryRunner): Promise<void> {
    await db.query(`
      CREATE FUNCTION preserve_wallet_topup() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'UPDATE' AND OLD.status = 'pending'
          AND NEW.status IN ('approved', 'rejected')
          AND (NEW.id, NEW.mechanic_id, NEW.amount, NEW.reference, NEW.created_at)
            IS NOT DISTINCT FROM
              (OLD.id, OLD.mechanic_id, OLD.amount, OLD.reference, OLD.created_at) THEN
          RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Top-up details and final decisions are immutable';
      END; $$;
      CREATE TRIGGER topup_immutable BEFORE UPDATE OR DELETE ON wallet_topups
        FOR EACH ROW EXECUTE FUNCTION preserve_wallet_topup();
    `);
  }

  async down(db: QueryRunner): Promise<void> {
    await db.query(`
      DROP TRIGGER topup_immutable ON wallet_topups;
      DROP FUNCTION preserve_wallet_topup();
    `);
  }
}
