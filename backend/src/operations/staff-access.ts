import { ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

export type StaffScope = 'verification' | 'support' | 'finance';

export async function staffScopes(tx: EntityManager, actor: string) {
  const [staff] = await tx.query<{ staff_scopes: StaffScope[] }[]>(
    "SELECT staff_scopes FROM users WHERE id=$1 AND role='admin' FOR SHARE",
    [actor],
  );
  if (!staff) throw new ForbiddenException();
  return staff.staff_scopes;
}

export async function checkStaff(
  tx: EntityManager,
  actor: string,
  scope: StaffScope,
  read?: string,
) {
  if (!read) {
    if (!(await staffScopes(tx, actor)).includes(scope)) throw new ForbiddenException();
    return;
  }
  // Checked and logged in one statement, because every round trip to the database is slow.
  const [staff] = await tx.query<{ allowed: boolean }[]>(
    `WITH staff AS (
       SELECT id,$2=ANY(staff_scopes) AS allowed FROM users WHERE id=$1 AND role='admin' FOR SHARE
     ), logged AS (
       INSERT INTO operations_audit(scope,actor_id,action,reason)
       SELECT $2,id,$3,'Staff queue access' FROM staff WHERE allowed
     ) SELECT allowed FROM staff`,
    [actor, scope, 'read.' + read],
  );
  if (!staff?.allowed) throw new ForbiddenException();
}
