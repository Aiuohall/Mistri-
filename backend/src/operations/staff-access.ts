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
  if (!(await staffScopes(tx, actor)).includes(scope)) throw new ForbiddenException();
  if (read)
    await tx.query(
      "INSERT INTO operations_audit(scope,actor_id,action,reason) VALUES($1,$2,$3,'Staff queue access')",
      [scope, actor, 'read.' + read],
    );
}
