import { randomUUID } from 'node:crypto';
import { formatAuditAction, formatDhakaTime } from './audit-pdf';
import { FilterForm, NavLink } from './console-client';
import { apiGet, readPage } from './session';
import { recordDecision } from './actions';

export const queues = {
  mechanics: {
    title: 'Mechanic verification',
    scope: 'verification',
    statuses: ['pending', 'legacy', 'verified', 'rejected', 'suspended'],
  },
  accounts: {
    title: 'Bans and penalties',
    scope: 'support',
    statuses: ['all', 'banned', 'penalty'],
  },
  jobs: { title: 'Service requests', scope: 'support' },
  disputes: { title: 'Disputes', scope: 'support', statuses: ['open', 'resolved'] },
  cancellations: {
    title: 'Cancelled jobs',
    scope: 'support',
    statuses: ['open', 'resolved', 'dismissed'],
  },
  reports: { title: 'Review reports', scope: 'support', statuses: ['open', 'hidden', 'dismissed'] },
  profiles: {
    title: 'Profile changes',
    scope: 'support',
    statuses: ['pending', 'approved', 'rejected'],
  },
  transfers: { title: 'Wallet top-ups', scope: 'finance' },
} as const;
export type QueueName = keyof typeof queues;
type CaseQueue = 'mechanics' | 'accounts' | 'disputes' | 'cancellations' | 'reports' | 'profiles';
type Item = {
  id: string;
  title: string;
  detail: string | null;
  status: string;
  version: number;
  request_id?: string;
  user_id?: string;
  last_reason?: string;
  customer_id?: string;
  mechanic_id?: string | null;
  banned_at?: string | null;
  ban_reason?: string | null;
  flags?: number;
  penalties?: Penalty[];
} & Partial<Cancellation>;
type Penalty = {
  id: string;
  amount: number;
  reason: string;
  status: 'due' | 'paid' | 'waived';
  created_at: string;
};
type Cancellation = {
  service_type: string;
  cancelled_from: string | null;
  cancel_reason: string | null;
  accepted_at: string | null;
  cancelled_at: string;
  vehicle: string;
  registration_number: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  mechanic_name: string | null;
  mechanic_phone: string | null;
  requested_again: boolean;
  still_waiting: boolean;
  other_mechanic_flags: number;
  other_pair_flags: number;
};
const cancelReasons: Record<string, string> = {
  mechanic_asked: 'The mechanic asked me to cancel',
  taking_too_long: 'It is taking too long',
  price_too_high: 'The price is too high',
  no_longer_needed: 'I no longer need help',
  other: 'Another reason',
};
const labels: Record<string, string> = {
  verify: 'Verify mechanic',
  reject: 'Reject profile',
  suspend: 'Suspend mechanic',
  'open-dispute': 'Open dispute',
  'report-review': 'Report review',
  resolve: 'Resolve dispute',
  hide: 'Hide review',
  dismiss: 'Dismiss report',
  'approve-profile': 'Approve change',
  'reject-profile': 'Reject change',
};
const cancellationLabels: Record<string, string> = {
  resolve: 'Reviewed: record the outcome',
  dismiss: 'Dismiss: nothing wrong',
};
function Contact({
  role,
  name,
  phone,
}: {
  role: string;
  name?: string | null;
  phone?: string | null;
}) {
  return (
    <p>
      {role}: <strong>{name || 'No name saved'}</strong> ·{' '}
      {phone ? (
        <a href={'tel:' + phone.replace(/[^+\d]/g, '')}>{phone}</a>
      ) : (
        'no phone number saved'
      )}
    </p>
  );
}
function CancellationDetails({ item }: { item: Item }) {
  if (!item.cancelled_at) return null;
  const signal = item.requested_again
    ? 'Customer may have had a problem: they asked for help with the same vehicle again.'
    : item.still_waiting
      ? 'Recent: the customer may still request help again.'
      : 'Possible commission bypass: no new request for this vehicle within 30 minutes.';
  const others = item.other_mechanic_flags ?? 0;
  const pair = item.other_pair_flags ?? 0;
  return (
    <>
      <p>
        <strong>{signal}</strong>
      </p>
      <Contact role="Customer" name={item.customer_name} phone={item.customer_phone} />
      <Contact role="Mechanic" name={item.mechanic_name} phone={item.mechanic_phone} />
      <p>
        Customer’s reason:{' '}
        {item.cancel_reason
          ? (cancelReasons[item.cancel_reason] ?? item.cancel_reason)
          : 'not given (older app version)'}
      </p>
      <p>
        {item.vehicle}
        {item.registration_number && ' (' + item.registration_number + ')'} ·{' '}
        {item.service_type?.replaceAll('_', ' ')} · cancelled {formatDhakaTime(item.cancelled_at)}
        {item.cancelled_from && ' while ' + item.cancelled_from.replaceAll('_', ' ')}
        {item.accepted_at && ' · accepted ' + formatDhakaTime(item.accepted_at)}
      </p>
      {others > 0 && (
        <p>
          <strong>
            {others} other flagged cancellation{others === 1 ? '' : 's'} for this mechanic
            {pair > 0 && ', ' + pair + ' with this same customer'}
          </strong>
        </p>
      )}
    </>
  );
}
export function DecisionForm({
  id,
  version = 0,
  view,
  actions,
}: {
  id: string;
  version?: number;
  view: QueueName;
  actions: string[];
}) {
  if (!actions.length) return null;
  return (
    <details>
      <summary>Take action</summary>
      <form action={recordDecision} className="review">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="version" value={version} />
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="commandId" value={randomUUID()} />
        <label>
          Action
          <select name="action" required defaultValue="">
            <option value="" disabled>
              Select an action
            </option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {(view === 'cancellations' && cancellationLabels[a]) || labels[a]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reason
          <textarea name="reason" rows={2} maxLength={500} required />
        </label>
        <button>Record decision</button>
      </form>
    </details>
  );
}
const taka = new Intl.NumberFormat('en-BD', { style: 'currency', currency: 'BDT' });
/** One form per action, so that a ban can never be picked by mistake from a list. */
function AccountAction({
  id,
  account,
  action,
  title,
  hint,
}: {
  id: string;
  account: string;
  action: string;
  title: string;
  hint: string;
}) {
  return (
    <details>
      <summary>{title}</summary>
      <form action={recordDecision} className="review">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="account" value={account} />
        <input type="hidden" name="version" value={0} />
        <input type="hidden" name="view" value="accounts" />
        <input type="hidden" name="action" value={action} />
        <input type="hidden" name="commandId" value={randomUUID()} />
        <p>{hint}</p>
        {action === 'penalty' && (
          <label>
            Amount in taka
            <input name="amount" type="number" min={1} max={100000} step="0.01" required />
          </label>
        )}
        <label>
          {action === 'ban' || action === 'penalty' ? 'Reason (the user will see this)' : 'Reason'}
          <textarea name="reason" rows={2} maxLength={500} required />
        </label>
        <button>{title}</button>
      </form>
    </details>
  );
}
function AccountDetails({ item }: { item: Item }) {
  const banned = item.status === 'banned';
  return (
    <>
      {banned && (
        <p>
          <strong>Banned {item.banned_at && formatDhakaTime(item.banned_at)}</strong> ·{' '}
          {item.ban_reason}
        </p>
      )}
      {!!item.flags && <p>Flagged cancellations: {item.flags}</p>}
      {item.penalties?.map((penalty) => (
        <div key={penalty.id}>
          <p>
            <strong>
              Penalty {taka.format(penalty.amount / 100)} · {penalty.status}
            </strong>{' '}
            · {formatDhakaTime(penalty.created_at)} · {penalty.reason}
          </p>
          {penalty.status === 'due' && (
            <>
              <AccountAction
                id={penalty.id}
                account={item.id}
                action="penalty-paid"
                title="Mark as paid"
                hint="Record how and when the money was received."
              />
              <AccountAction
                id={penalty.id}
                account={item.id}
                action="penalty-waive"
                title="Waive penalty"
                hint="The user no longer has to pay this penalty."
              />
            </>
          )}
        </div>
      ))}
      <AccountAction
        id={item.id}
        account={item.id}
        action="penalty"
        title="Add penalty"
        hint="The app shows the amount and reason until you mark it as paid or waived. No money is taken automatically."
      />
      {banned ? (
        <AccountAction
          id={item.id}
          account={item.id}
          action="unban"
          title="Lift ban"
          hint="The user can use Mistri again straight away."
        />
      ) : (
        <AccountAction
          id={item.id}
          account={item.id}
          action="ban"
          title="Ban account"
          hint="This blocks the account until staff lift the ban, and cancels any unfinished jobs. Check the evidence and hear the user first, unless someone is in danger."
        />
      )}
    </>
  );
}
function AccountLinks({ item }: { item: Item }) {
  const people = [
    { label: 'Customer account', id: item.customer_id },
    { label: 'Mechanic account', id: item.mechanic_id },
  ].filter((person) => person.id);
  if (!people.length) return null;
  return (
    <p>
      Ban or penalty:{' '}
      {people.map((person, index) => (
        <span key={person.label}>
          {index > 0 && ' · '}
          <NavLink href={'/ops?view=accounts&q=' + person.id}>{person.label}</NavLink>
        </span>
      ))}
    </p>
  );
}
function actionsFor(view: CaseQueue, status: string) {
  if (view === 'accounts') return [];
  if (view === 'mechanics') {
    if (status === 'verified') return ['suspend'];
    if (status === 'legacy') return ['verify', 'reject', 'suspend'];
    // Rejected mechanics come back as pending once they send corrected details.
    if (status === 'rejected') return [];
    return status === 'pending' ? ['verify', 'reject'] : ['verify'];
  }
  if (view === 'profiles') return status === 'pending' ? ['approve-profile', 'reject-profile'] : [];
  if (status !== 'open') return [];
  if (view === 'cancellations') return ['resolve', 'dismiss'];
  return view === 'disputes' ? ['resolve'] : ['hide', 'dismiss'];
}
export function staffQueuePath(view: CaseQueue, status?: string, after?: string, search?: string) {
  const { statuses } = queues[view];
  const selected = status && statuses.some((s) => s === status) ? status : statuses[0];
  const q = view === 'accounts' ? search : undefined;
  const query = new URLSearchParams({ status: selected, ...(q ? { q } : {}) });
  if (after) query.set('after', after);
  return { selected, q, path: '/operations/' + view + '?' + query };
}
export async function StaffQueue({
  token,
  view,
  status,
  after,
  search,
}: {
  token: string;
  view: CaseQueue;
  status?: string;
  after?: string;
  search?: string;
}) {
  const { title, statuses } = queues[view];
  const { selected, q, path } = staffQueuePath(view, status, after, search);
  const base = '/ops?' + new URLSearchParams({ view, status: selected, ...(q ? { q } : {}) });
  const { data: body } = await apiGet(token, path);
  const data = readPage<Item>(body);
  return (
    <section>
      <div className="heading">
        <h1>{title}</h1>
        <NavLink href={base}>Refresh</NavLink>
      </div>
      <FilterForm>
        <input type="hidden" name="view" value={view} />
        <label>
          Status
          <select key={selected} name="status" defaultValue={selected}>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {s === 'penalty' ? 'penalty due' : s}
              </option>
            ))}
          </select>
        </label>
        {view === 'accounts' && (
          <label>
            Name, phone, email or account ID
            <input key={q} name="q" type="search" maxLength={120} defaultValue={q} />
          </label>
        )}
        <button className="secondary">Apply filter</button>
      </FilterForm>
      {!data ? (
        <p role="alert">Unable to load the queue. Check your staff access and refresh.</p>
      ) : !data.items.length ? (
        <p className="empty">No records match this filter.</p>
      ) : (
        <ul className="records">
          {data.items.map((item) => (
            <li key={item.id}>
              <div className="row">
                <strong>{item.title}</strong>
                <span>{item.status}</span>
              </div>
              {item.detail && <p>{item.detail}</p>}
              <CancellationDetails item={item} />
              {view === 'accounts' && <AccountDetails item={item} />}
              <AccountLinks
                item={view === 'mechanics' ? { ...item, mechanic_id: item.id } : item}
              />
              <div className="meta">
                {item.request_id
                  ? 'Request ' + item.request_id
                  : item.user_id
                    ? 'Account ' + item.user_id
                    : (view === 'accounts' ? 'Account ' : 'Mechanic ') + item.id}
              </div>
              {item.last_reason && <p>Latest decision · {item.last_reason}</p>}
              <DecisionForm
                view={view}
                id={item.id}
                version={item.version}
                actions={actionsFor(view, item.status)}
              />
            </li>
          ))}
        </ul>
      )}
      <nav className="paging" aria-label="Queue pages">
        {after && <NavLink href={base}>First page</NavLink>}
        {data?.next && <NavLink href={base + '&after=' + data.next}>Next 25 →</NavLink>}
      </nav>
    </section>
  );
}

type Event = {
  id: string;
  actor_id: string;
  subject_id: string | null;
  action: string;
  reason: string;
  created_at: string;
};
export async function Audit({
  token,
  scopes,
  scope,
  before,
}: {
  token: string;
  scopes: string[];
  scope?: string;
  before?: string;
}) {
  const selected = scope && scopes.includes(scope) ? scope : scopes[0];
  const query = new URLSearchParams({ scope: selected });
  if (before) query.set('before', before);
  const res = await apiGet(token, '/operations/audit?' + query);
  const data = readPage<Event>(res.data);
  const exportQuery = new URLSearchParams(query);
  if (data?.items.length) exportQuery.set('ids', data.items.map((event) => event.id).join(','));
  const pdfExportQuery = new URLSearchParams(exportQuery);
  pdfExportQuery.set('format', 'pdf');
  const jsonExportQuery = new URLSearchParams(exportQuery);
  jsonExportQuery.set('format', 'json');
  return (
    <section>
      <div className="heading">
        <h1>Audit history</h1>
        {!!data?.items.length && (
          <div className="controls">
            <a className="button-link" href={'/audit-export?' + pdfExportQuery}>
              Download this page (PDF)
            </a>
            <a href={'/audit-export?' + jsonExportQuery}>JSON</a>
          </div>
        )}
      </div>
      <FilterForm>
        <input name="view" type="hidden" value="audit" />
        <label>
          Permission
          <select key={selected} name="scope" defaultValue={selected}>
            {scopes.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <button className="secondary">Apply filter</button>
      </FilterForm>
      {!data ? (
        <p role="alert">Unable to load audit history. Refresh to try again.</p>
      ) : !data.items.length ? (
        <p className="empty">No audit entries on this page.</p>
      ) : (
        <ul className="records">
          {data.items.map((e) => (
            <li key={e.id}>
              <strong>{formatAuditAction(e.action)}</strong> · {formatDhakaTime(e.created_at)}
              <p>{e.reason}</p>
              <div className="meta">
                Action {e.action} · Staff {e.actor_id}
                {e.subject_id && ' · Record ' + e.subject_id}
              </div>
            </li>
          ))}
        </ul>
      )}
      <nav className="paging" aria-label="Audit pages">
        {before && <NavLink href={'/ops?view=audit&scope=' + selected}>First page</NavLink>}
        {data?.next && (
          <NavLink href={'/ops?view=audit&scope=' + selected + '&before=' + data.next}>
            Older entries →
          </NavLink>
        )}
      </nav>
    </section>
  );
}
