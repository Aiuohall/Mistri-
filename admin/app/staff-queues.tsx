import { randomUUID } from 'node:crypto';
import { formatAuditAction, formatDhakaTime } from './audit-pdf';
import { apiRequest } from './session';
import { recordDecision } from './actions';

export const queues = {
  mechanics: {
    title: 'Mechanic verification',
    scope: 'verification',
    statuses: ['pending', 'legacy', 'verified', 'rejected', 'suspended'],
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
type CaseQueue = 'mechanics' | 'disputes' | 'cancellations' | 'reports' | 'profiles';
type Item = {
  id: string;
  title: string;
  detail: string | null;
  status: string;
  version: number;
  request_id?: string;
  user_id?: string;
  last_reason?: string;
} & Partial<Cancellation>;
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
function actionsFor(view: CaseQueue, status: string) {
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
export async function StaffQueue({
  token,
  view,
  status,
  after,
}: {
  token: string;
  view: CaseQueue;
  status?: string;
  after?: string;
}) {
  const { title, statuses } = queues[view];
  const selected = status && statuses.some((s) => s === status) ? status : statuses[0];
  const base = '/ops?' + new URLSearchParams({ view, status: selected });
  const query = new URLSearchParams({ status: selected });
  if (after) query.set('after', after);
  const response = await apiRequest(token, '/operations/' + view + '?' + query).catch(() => null);
  const data: { items: Item[]; next: string | null } | null = response?.ok
    ? await response.json()
    : null;
  return (
    <section>
      <div className="heading">
        <h1>{title}</h1>
        <a href={base}>Refresh</a>
      </div>
      <form action="/ops" className="filters" method="get">
        <input type="hidden" name="view" value={view} />
        <label>
          Status
          <select key={selected} name="status" defaultValue={selected}>
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <button className="secondary">Apply filter</button>
      </form>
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
              <div className="meta">
                {item.request_id
                  ? 'Request ' + item.request_id
                  : item.user_id
                    ? 'Account ' + item.user_id
                    : 'Mechanic ' + item.id}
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
        {after && <a href={base}>First page</a>}
        {data?.next && <a href={base + '&after=' + data.next}>Next 25 →</a>}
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
  const res = await apiRequest(token, '/operations/audit?' + query).catch(() => null);
  const data: { items: Event[]; next: string | null } | null = res?.ok ? await res.json() : null;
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
      <form action="/ops" method="get" className="filters">
        <input name="view" type="hidden" value="audit" />
        <label>
          Permission
          <select name="scope" defaultValue={selected}>
            {scopes.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <button className="secondary">Apply filter</button>
      </form>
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
        {before && <a href={'/ops?view=audit&scope=' + selected}>First page</a>}
        {data?.next && (
          <a href={'/ops?view=audit&scope=' + selected + '&before=' + data.next}>Older entries →</a>
        )}
      </nav>
    </section>
  );
}
