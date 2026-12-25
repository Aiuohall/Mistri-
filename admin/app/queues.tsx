import { FilterForm, NavLink } from './console-client';
import { apiGet, readPage } from './session';
import { decide } from './actions';
import { DecisionForm } from './staff-queues';

const jobStatuses = [
  'open',
  'assigned',
  'en_route',
  'arrived',
  'in_progress',
  'completed',
  'paid',
  'cancelled',
];
const transferStatuses = ['pending', 'approved', 'rejected'];
type Job = {
  id: string;
  service_type: string;
  status: string;
  updated_at: string;
  has_review: boolean;
};
type Transfer = {
  id: string;
  reference: string;
  amount: number;
  status: string;
  reason: string | null;
  actor_id: string | null;
  created_at: string;
  decided_at: string | null;
};
const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Dhaka',
});
const amount = new Intl.NumberFormat('en-BD', { style: 'currency', currency: 'BDT' });
const label = (status: string) => status.replaceAll('_', ' ');

function Review({ t }: { t: Transfer }) {
  return (
    <details>
      <summary>Review transfer</summary>
      <form action={decide} className="review">
        <input type="hidden" name="id" value={t.id} />
        <p>
          Match <strong>{t.reference}</strong> and <strong>{amount.format(t.amount / 100)}</strong>{' '}
          against the sandbox statement before approving.
        </p>
        <label>
          Decision reason
          <textarea name="reason" required maxLength={500} rows={2} />
        </label>
        <div className="controls">
          <button name="status" value="approved">
            Approve credit
          </button>
          <button className="secondary" name="status" value="rejected">
            Reject transfer
          </button>
        </div>
      </form>
    </details>
  );
}

export function queuePath(transfers: boolean, status?: string, after?: string) {
  const statuses = transfers ? transferStatuses : jobStatuses;
  const selected = statuses.includes(status ?? '') ? status! : transfers ? 'pending' : '';
  const query = new URLSearchParams();
  if (selected) query.set('status', selected);
  if (after) query.set('after', after);
  return { selected, path: '/operations/' + (transfers ? 'transfers' : 'jobs') + '?' + query };
}

export async function Queue({
  token,
  transfers,
  status,
  after,
}: {
  token: string;
  transfers: boolean;
  status?: string;
  after?: string;
}) {
  const statuses = transfers ? transferStatuses : jobStatuses;
  const { selected, path } = queuePath(transfers, status, after);
  const view = transfers ? 'transfers' : 'jobs';
  const response = await apiGet(token, path);
  const page = readPage<Job | Transfer>(response.data);
  const firstPage = '/ops?view=' + view + '&status=' + selected;
  return (
    <section>
      <div className="heading">
        <div>
          <p className="kicker">{transfers ? 'Sandbox finance' : 'Service desk'}</p>
          <h1>{transfers ? 'Wallet top-ups' : 'Service requests'}</h1>
        </div>
        <NavLink href={firstPage}>Refresh</NavLink>
      </div>
      <FilterForm>
        <input name="view" type="hidden" value={view} />
        <label>
          Status
          <select key={selected} defaultValue={selected} name="status">
            {!transfers && <option value="">All statuses</option>}
            {statuses.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
        <button className="secondary">Apply filter</button>
      </FilterForm>
      {!page ? (
        <p role="alert">
          {response.status === 403 && transfers
            ? 'Sandbox finance is unavailable for this session.'
            : 'Unable to load this queue. Refresh to try again.'}
        </p>
      ) : (
        <QueueResults page={page} transfers={transfers} firstPage={firstPage} after={after} />
      )}
    </section>
  );
}

function QueueResults({
  page,
  transfers,
  firstPage,
  after,
}: {
  page: { items: (Job | Transfer)[]; next: string | null };
  transfers: boolean;
  firstPage: string;
  after?: string;
}) {
  const { items, next } = page;
  return (
    <>
      <p className="meta">Times in Dhaka</p>
      {!items.length ? (
        <p className="empty">
          No {transfers ? 'transfers' : 'service requests'} match this filter.
        </p>
      ) : (
        <ul className="records">
          {transfers
            ? (items as Transfer[]).map((t) => (
                <li key={t.id}>
                  <div className="row">
                    <strong>{t.reference}</strong>
                    <span>{amount.format(t.amount / 100)}</span>
                  </div>
                  <div className="meta">
                    {label(t.status)} · Submitted {date.format(new Date(t.created_at))}
                  </div>
                  {t.status === 'pending' ? (
                    <Review t={t} />
                  ) : (
                    <p>
                      Decision by {t.actor_id} ·{' '}
                      {t.decided_at && date.format(new Date(t.decided_at))}
                      <br />
                      {t.reason}
                    </p>
                  )}
                </li>
              ))
            : (items as Job[]).map((j) => (
                <li key={j.id}>
                  <div className="row">
                    <strong>{j.service_type}</strong>
                    <span className="status">{label(j.status)}</span>
                  </div>
                  <div className="meta">
                    Request {j.id} · Updated {date.format(new Date(j.updated_at))}
                  </div>
                  <DecisionForm
                    id={j.id}
                    view="jobs"
                    actions={j.has_review ? ['open-dispute', 'report-review'] : ['open-dispute']}
                  />
                </li>
              ))}
        </ul>
      )}
      <nav className="paging" aria-label="Queue pages">
        {after && <NavLink href={firstPage}>First page</NavLink>}
        {next && (
          <NavLink href={firstPage + '&after=' + encodeURIComponent(next)}>Next 25 →</NavLink>
        )}
      </nav>
    </>
  );
}
