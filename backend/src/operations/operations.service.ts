import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { JobEventsGateway } from '../job-engagement/job-events.gateway';
import { checkStaff, staffScopes, type StaffScope } from './staff-access';

export const mechanicStates = ['legacy', 'pending', 'verified', 'rejected', 'suspended'];
export const caseStates = ['open', 'resolved', 'dismissed', 'hidden'];
export const profileStates = ['pending', 'approved', 'rejected'];
export const accountStates = ['all', 'banned', 'penalty'];
export const commands = [
  'verify',
  'reject',
  'suspend',
  'open-dispute',
  'report-review',
  'resolve',
  'dismiss',
  'hide',
  'approve-profile',
  'reject-profile',
  'ban',
  'unban',
  'penalty',
  'penalty-paid',
  'penalty-waive',
] as const;
type Command = (typeof commands)[number];
export interface Decision {
  action: Command;
  commandId: string;
  version: number;
  reason: string;
  amount?: number;
}

/** How long a customer has to request help again before a cancellation looks like a bypass. */
const REPEAT_REQUEST_MINUTES = 30;

export function page<T extends { id: string }>(rows: T[]) {
  const items = rows.slice(0, 25);
  return { items, next: rows.length > 25 ? items[24]!.id : null };
}

@Injectable()
export class OperationsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Optional() @Inject(JobEventsGateway) private readonly gateway?: JobEventsGateway,
  ) {}

  async alerts(actor: string) {
    return this.db.transaction(async (tx) => {
      const scopes = await staffScopes(tx, actor);
      let openReviews = 0;
      let openDisputes = 0;
      let openCancellations = 0;
      let pendingMechanics = 0;
      let pendingProfiles = 0;
      if (scopes.includes('support')) {
        const [counts] = await tx.query<
          Array<{ open_reviews: number; open_disputes: number; open_cancellations: number }>
        >(
          `SELECT
             count(*) FILTER (WHERE kind = 'review' AND status = 'open')::int AS open_reviews,
             count(*) FILTER (WHERE kind = 'dispute' AND status = 'open')::int AS open_disputes,
             count(*) FILTER (WHERE kind = 'cancellation' AND status = 'open')::int AS open_cancellations
           FROM operations_cases`,
        );
        openReviews = counts?.open_reviews ?? 0;
        openDisputes = counts?.open_disputes ?? 0;
        openCancellations = counts?.open_cancellations ?? 0;
        const [profiles] = await tx.query<Array<{ pending: number }>>(
          "SELECT count(*)::int AS pending FROM profile_change_requests WHERE status = 'pending'",
        );
        pendingProfiles = profiles?.pending ?? 0;
      }
      if (scopes.includes('verification')) {
        const [counts] = await tx.query<Array<{ pending_mechanics: number }>>(
          "SELECT count(*)::int AS pending_mechanics FROM mechanics WHERE verification = 'pending'",
        );
        pendingMechanics = counts?.pending_mechanics ?? 0;
      }
      return { openReviews, openDisputes, openCancellations, pendingMechanics, pendingProfiles };
    });
  }

  async queue(
    actor: string,
    queue: 'mechanics' | 'disputes' | 'cancellations' | 'reports' | 'profiles',
    status: string,
    after?: string,
  ) {
    const mechanics = queue === 'mechanics';
    const profiles = queue === 'profiles';
    if (!(mechanics ? mechanicStates : profiles ? profileStates : caseStates).includes(status))
      throw new BadRequestException('Unknown status.');
    return this.db.transaction(async (tx) => {
      await checkStaff(tx, actor, mechanics ? 'verification' : 'support', queue);
      if (mechanics)
        return page(
          await tx.query<{ id: string }[]>(
            `SELECT m.user_id AS id,m.display_name AS title,m.verification AS status,m.verification_version AS version,
          concat_ws(' · ',
            nullif(array_to_string(m.service_types,', '), ''),
            nullif(u.full_name, ''),
            nullif(u.phone, ''),
            nullif(m.workshop_address, ''),
            CASE WHEN m.national_id IS NOT NULL AND m.national_id <> '' THEN concat('ID: ', m.national_id) END,
            CASE WHEN m.experience_years IS NOT NULL THEN concat(m.experience_years, ' yrs exp') END
          ) AS detail,
          (SELECT reason FROM operations_audit WHERE subject_id=m.user_id AND scope='verification' ORDER BY id DESC LIMIT 1) AS last_reason
          FROM mechanics m JOIN users u ON u.id=m.user_id
          WHERE m.verification=$1 AND ($2::uuid IS NULL OR m.user_id>$2) ORDER BY m.user_id LIMIT 26`,
            [status, after ?? null],
          ),
        );
      if (profiles)
        return page(
          await tx.query<{ id: string }[]>(
            `SELECT p.id,coalesce(u.full_name,u.email,'Unnamed account') AS title,p.status,0 AS version,
          p.user_id,
          concat_ws(' · ',
            initcap(u.role::text),
            CASE WHEN p.full_name IS NOT NULL THEN concat('Requested name: ', p.full_name) END,
            CASE WHEN p.phone IS NOT NULL THEN concat('Requested phone: ', p.phone) END,
            CASE WHEN p.status='pending' AND p.phone IS NOT NULL THEN concat('Current phone: ', u.phone) END
          ) AS detail,
          (SELECT reason FROM operations_audit WHERE subject_id=p.id AND scope='support' ORDER BY id DESC LIMIT 1) AS last_reason
          FROM profile_change_requests p JOIN users u ON u.id=p.user_id
          WHERE p.status=$1 AND ($2::uuid IS NULL OR p.id>$2) ORDER BY p.id LIMIT 26`,
            [status, after ?? null],
          ),
        );
      if (queue === 'cancellations')
        return page(
          await tx.query<{ id: string }[]>(
            `SELECT c.id,c.request_id,c.status,c.reason AS title,0 AS version,NULL AS detail,
          s.customer_id,s.mechanic_id,s.service_type,s.cancelled_from,s.cancel_reason,s.accepted_at,s.cancelled_at,
          v.label AS vehicle,v.registration_number,
          cu.full_name AS customer_name,cu.phone AS customer_phone,
          m.display_name AS mechanic_name,mu.phone AS mechanic_phone,
          EXISTS(SELECT 1 FROM service_requests n WHERE n.vehicle_id=s.vehicle_id AND n.id<>s.id
            AND n.created_at>=s.cancelled_at
            AND n.created_at<=s.cancelled_at+$3*interval '1 minute') AS requested_again,
          s.cancelled_at>now()-$3*interval '1 minute' AS still_waiting,
          (SELECT count(*)::int FROM operations_cases oc JOIN service_requests os ON os.id=oc.request_id
            WHERE oc.kind='cancellation' AND oc.status<>'dismissed' AND oc.id<>c.id
              AND os.mechanic_id=s.mechanic_id) AS other_mechanic_flags,
          (SELECT count(*)::int FROM operations_cases oc JOIN service_requests os ON os.id=oc.request_id
            WHERE oc.kind='cancellation' AND oc.status<>'dismissed' AND oc.id<>c.id
              AND os.mechanic_id=s.mechanic_id AND os.customer_id=s.customer_id) AS other_pair_flags,
          (SELECT reason FROM operations_audit WHERE subject_id=c.id AND scope='support' ORDER BY id DESC LIMIT 1) AS last_reason
          FROM operations_cases c
          JOIN service_requests s ON s.id=c.request_id
          JOIN vehicles v ON v.id=s.vehicle_id
          JOIN users cu ON cu.id=s.customer_id
          LEFT JOIN mechanics m ON m.user_id=s.mechanic_id
          LEFT JOIN users mu ON mu.id=s.mechanic_id
          WHERE c.kind='cancellation' AND c.status=$1 AND ($2::uuid IS NULL OR c.id>$2)
          ORDER BY c.id LIMIT 26`,
            [status, after ?? null, REPEAT_REQUEST_MINUTES],
          ),
        );
      return page(
        await tx.query<{ id: string }[]>(
          `SELECT c.id,c.request_id,c.status,c.reason AS title,0 AS version,s.customer_id,s.mechanic_id,
          CASE WHEN c.kind='review' THEN concat(r.rating,'/5 · ',r.comment) END AS detail,
          (SELECT reason FROM operations_audit WHERE subject_id=c.id AND scope='support' ORDER BY id DESC LIMIT 1) AS last_reason
          FROM operations_cases c JOIN service_requests s ON s.id=c.request_id
          LEFT JOIN job_reviews r ON c.kind='review' AND r.request_id=c.request_id
          WHERE c.kind=$1 AND c.status=$2 AND ($3::uuid IS NULL OR c.id>$3) ORDER BY c.id LIMIT 26`,
          [queue === 'disputes' ? 'dispute' : 'review', status, after ?? null],
        ),
      );
    });
  }

  /** Customers and mechanics, for finding someone and acting on a violation. */
  accounts(actor: string, status: string, search?: string, after?: string) {
    if (!accountStates.includes(status)) throw new BadRequestException('Unknown status.');
    return this.db.transaction(async (tx) => {
      await checkStaff(tx, actor, 'support', 'accounts');
      return page(
        await tx.query<{ id: string }[]>(
          `SELECT u.id,coalesce(u.full_name,m.display_name,u.email,'Unnamed account') AS title,
          CASE WHEN u.banned_at IS NULL THEN 'active' ELSE 'banned' END AS status,0 AS version,
          concat_ws(' · ',initcap(u.role::text),nullif(m.display_name,''),u.phone,u.email,u.city_area) AS detail,
          u.banned_at,u.ban_reason,
          (SELECT count(*)::int FROM operations_cases c JOIN service_requests s ON s.id=c.request_id
            WHERE c.kind='cancellation' AND c.status<>'dismissed'
              AND (s.customer_id=u.id OR s.mechanic_id=u.id)) AS flags,
          (SELECT coalesce(json_agg(json_build_object('id',p.id,'amount',p.amount,'reason',p.reason,
            'status',p.status,'created_at',p.created_at) ORDER BY p.created_at DESC),'[]'::json)
            FROM account_penalties p WHERE p.user_id=u.id) AS penalties
          FROM users u LEFT JOIN mechanics m ON m.user_id=u.id
          WHERE u.role<>'admin' AND ($2::uuid IS NULL OR u.id>$2)
            AND CASE $1 WHEN 'banned' THEN u.banned_at IS NOT NULL
              WHEN 'penalty' THEN EXISTS(SELECT 1 FROM account_penalties p WHERE p.user_id=u.id AND p.status='due')
              ELSE true END
            AND ($3::text IS NULL OR u.id::text=lower($3)
              OR position(lower($3) IN lower(concat_ws(' ',u.full_name,m.display_name,u.email)))>0
              OR ($3 ~ '^[+0-9 ()-]{6,}$' AND position(
                right(regexp_replace($3,'\\D','','g'),10) IN regexp_replace(u.phone,'\\D','','g'))>0))
          ORDER BY u.id LIMIT 26`,
          [status, after ?? null, search || null],
        ),
      );
    });
  }

  audit(actor: string, scope: StaffScope, before?: string, ids?: string[]) {
    return this.db.transaction(async (tx) => {
      await checkStaff(tx, actor, scope, 'audit');
      return page(
        await tx.query<{ id: string }[]>(
          `SELECT id::text AS id,scope,actor_id,subject_id,action,reason,created_at FROM operations_audit a
         WHERE scope=$1 AND ($2::bigint IS NULL OR a.id<$2)
           AND ($3::bigint[] IS NULL OR a.id=ANY($3)) ORDER BY a.id DESC LIMIT 26`,
          [scope, before ?? null, ids ?? null],
        ),
      );
    });
  }

  async decide(actor: string, id: string, dto: Decision) {
    const verification = ['verify', 'reject', 'suspend'].includes(dto.action);
    const scope = verification ? 'verification' : 'support';
    if ((dto.action === 'penalty') !== (dto.amount !== undefined))
      throw new BadRequestException('Enter an amount for a penalty only.');
    const given = dto.reason.trim();
    // The history cannot be edited, so it is also the lasting record of the amount.
    const reason =
      dto.amount === undefined ? given : `BDT ${(dto.amount / 100).toFixed(2)} · ${given}`;
    const result = await this.db.transaction(async (tx) => {
      await checkStaff(tx, actor, scope);
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [dto.commandId]);
      const [prior] = await tx.query<
        {
          actor_id: string;
          subject_id: string;
          action: string;
          reason: string;
          expected_version: number;
        }[]
      >(
        'SELECT actor_id,subject_id,action,reason,expected_version FROM operations_audit WHERE command_id=$1',
        [dto.commandId],
      );
      if (prior) {
        if (
          prior.actor_id !== actor ||
          prior.subject_id !== id ||
          prior.action !== dto.action ||
          prior.reason !== reason ||
          prior.expected_version !== dto.version
        )
          throw new ConflictException('Decision reference already used.');
        return { action: dto.action };
      }
      if (verification) await this.verify(tx, id, dto);
      else if (dto.action === 'ban' || dto.action === 'unban' || dto.action === 'penalty')
        await this.enforce(tx, id, dto.action, given, dto.amount);
      else if (dto.action === 'penalty-paid' || dto.action === 'penalty-waive')
        await this.closePenalty(tx, id, dto.action === 'penalty-paid' ? 'paid' : 'waived');
      else if (dto.action === 'approve-profile' || dto.action === 'reject-profile')
        await this.decideProfile(tx, id, dto.action === 'approve-profile');
      else if (dto.action === 'open-dispute' || dto.action === 'report-review') {
        const review = dto.action === 'report-review';
        const [job] = await tx.query(
          `SELECT id FROM service_requests WHERE id=$1
          AND ($2=false OR EXISTS(SELECT 1 FROM job_reviews WHERE request_id=$1 AND published)) FOR SHARE`,
          [id, review],
        );
        if (!job)
          throw new NotFoundException(
            review ? 'No published review for this request.' : 'Request not found.',
          );
        const inserted = await tx.query(
          `INSERT INTO operations_cases(request_id,kind,reason) VALUES($1,$2,$3)
          ON CONFLICT DO NOTHING RETURNING id`,
          [id, review ? 'review' : 'dispute', reason],
        );
        if (!inserted.length) throw new ConflictException('There is already an open case.');
      } else await this.resolve(tx, id, dto.action);
      await tx.query(
        `INSERT INTO operations_audit(scope,actor_id,subject_id,action,reason,command_id,expected_version)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [scope, actor, id, dto.action, reason, dto.commandId, dto.version],
      );
      return { action: dto.action };
    });
    if (dto.action === 'ban') this.gateway?.disconnectUser(id);
    return result;
  }

  private async enforce(
    tx: EntityManager,
    id: string,
    action: 'ban' | 'unban' | 'penalty',
    reason: string,
    amount?: number,
  ) {
    const [account] = await tx.query<{ role: string; banned: boolean }[]>(
      'SELECT role,banned_at IS NOT NULL AS banned FROM users WHERE id=$1 FOR UPDATE',
      [id],
    );
    if (!account) throw new NotFoundException('Account not found.');
    if (account.role === 'admin')
      throw new ConflictException('Staff accounts cannot be banned or penalised here.');
    if (action === 'penalty') {
      await tx.query('INSERT INTO account_penalties(user_id,amount,reason) VALUES($1,$2,$3)', [
        id,
        amount,
        reason,
      ]);
      return;
    }
    if (account.banned === (action === 'ban')) throw new ConflictException('Refresh the account.');
    if (action === 'unban') {
      await tx.query(
        'UPDATE users SET banned_at=NULL,ban_reason=NULL,updated_at=now() WHERE id=$1',
        [id],
      );
      return;
    }
    await tx.query('UPDATE users SET banned_at=now(),ban_reason=$2,updated_at=now() WHERE id=$1', [
      id,
      reason,
    ]);
    await tx.query(
      `UPDATE mechanics SET is_online=false,current_location=NULL,location_updated_at=NULL,updated_at=now()
       WHERE user_id=$1`,
      [id],
    );
    await tx.query('DELETE FROM push_installations WHERE user_id=$1', [id]);
    // Nobody should be left waiting for, or travelling to, a banned account.
    await tx.query(
      `WITH stopped AS (
         UPDATE service_requests SET status='cancelled',cancelled_from=status::text,
           cancelled_at=now(),updated_at=now()
         WHERE (customer_id=$1 OR mechanic_id=$1)
           AND status IN ('open','assigned','en_route','arrived','in_progress')
         RETURNING id,customer_id,mechanic_id
       ) INSERT INTO job_outbox(request_id,recipient_id,kind,notify)
         SELECT id,customer_id,'status',true FROM stopped WHERE mechanic_id=$1`,
      [id],
    );
  }

  private async closePenalty(tx: EntityManager, id: string, status: 'paid' | 'waived') {
    const closed = await tx.query<{ id: string }[]>(
      `WITH closed AS (UPDATE account_penalties SET status=$2,closed_at=now()
        WHERE id=$1 AND status='due' RETURNING id) SELECT id FROM closed`,
      [id, status],
    );
    if (!closed.length) throw new ConflictException('Refresh the account.');
  }

  private async verify(tx: EntityManager, id: string, dto: Decision) {
    const [profile] = await tx.query<{ verification: string; verification_version: number }[]>(
      'SELECT verification,verification_version FROM mechanics WHERE user_id=$1 FOR UPDATE',
      [id],
    );
    if (!profile) throw new NotFoundException('Mechanic not found.');
    const target =
      dto.action === 'verify' ? 'verified' : dto.action === 'reject' ? 'rejected' : 'suspended';
    const allowed =
      target === 'rejected'
        ? ['legacy', 'pending']
        : target === 'suspended'
          ? ['verified', 'legacy']
          : // A rejected mechanic must send corrected details first, which returns them to pending.
            ['pending', 'legacy', 'suspended'];
    if (profile.verification_version !== dto.version || !allowed.includes(profile.verification))
      throw new ConflictException('Refresh the mechanic queue.');
    await tx.query(
      `UPDATE mechanics SET verification=$2,verification_version=verification_version+1,
       is_online= is_online AND $2='verified', current_location=CASE WHEN $2='verified' THEN current_location END,
       location_updated_at=CASE WHEN $2='verified' THEN location_updated_at END,updated_at=now() WHERE user_id=$1`,
      [id, target],
    );
  }

  private async decideProfile(tx: EntityManager, id: string, approve: boolean) {
    const [request] = await tx.query<{ user_id: string }[]>(
      'SELECT user_id FROM profile_change_requests WHERE id=$1',
      [id],
    );
    if (!request) throw new NotFoundException('Profile change not found.');
    // Same lock order as a user editing their profile: account first, then request.
    await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [request.user_id]);
    const [decided] = await tx.query<{ full_name: string | null; phone: string | null }[]>(
      `WITH decided AS (
         UPDATE profile_change_requests SET status=$2,decided_at=now()
         WHERE id=$1 AND status='pending' RETURNING full_name,phone
       ) SELECT full_name,phone FROM decided`,
      [id, approve ? 'approved' : 'rejected'],
    );
    if (!decided) throw new ConflictException('Refresh the profile queue.');
    if (approve)
      await tx.query(
        `UPDATE users SET full_name=coalesce($2,full_name),phone=coalesce($3,phone),updated_at=now()
         WHERE id=$1`,
        [request.user_id, decided.full_name, decided.phone],
      );
  }

  private async resolve(tx: EntityManager, id: string, action: Command) {
    const [entry] = await tx.query<{ kind: string; status: string; request_id: string }[]>(
      'SELECT kind,status,request_id FROM operations_cases WHERE id=$1 FOR UPDATE',
      [id],
    );
    if (!entry) throw new NotFoundException('Case not found.');
    const allowed: Record<string, Command[]> = {
      dispute: ['resolve'],
      review: ['hide', 'dismiss'],
      cancellation: ['resolve', 'dismiss'],
    };
    if (entry.status !== 'open' || !allowed[entry.kind]?.includes(action))
      throw new ConflictException('Refresh the case queue.');
    if (action === 'hide')
      await tx.query('UPDATE job_reviews SET published=false WHERE request_id=$1', [
        entry.request_id,
      ]);
    await tx.query('UPDATE operations_cases SET status=$2 WHERE id=$1', [
      id,
      action === 'resolve' ? 'resolved' : action === 'hide' ? 'hidden' : 'dismissed',
    ]);
  }
}
