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
  reports: { title: 'Review reports', scope: 'support', statuses: ['open', 'hidden', 'dismissed'] },
  profiles: {
    title: 'Profile changes',
    scope: 'support',
    statuses: ['pending', 'approved', 'rejected'],
  },
  transfers: { title: 'Wallet top-ups', scope: 'finance' },
} as const;
export type QueueName = keyof typeof queues;
type CaseQueue = 'mechanics' | 'disputes' | 'reports' | 'profiles';
type Item = {
  id: string;
  title: string;
  detail: string | null;
  status: string;
  version: number;
  request_id?: string;
  user_id?: string;
  last_reason?: string;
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
                {labels[a]}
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
