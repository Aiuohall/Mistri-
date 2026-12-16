import { apiRequest } from './session';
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
  const selected = statuses.includes(status ?? '') ? status! : transfers ? 'pending' : '';
  const view = transfers ? 'transfers' : 'jobs';
  const query = new URLSearchParams();
  if (selected) query.set('status', selected);
  if (after) query.set('after', after);
  const response = await apiRequest(token, '/operations/' + view + '?' + query).catch(() => null);
  const firstPage = '/ops?view=' + view + '&status=' + selected;
  return (
    <section>
      <div className="heading">
        <div>
          <p className="kicker">{transfers ? 'Sandbox finance' : 'Service desk'}</p>
          <h1>{transfers ? 'Wallet top-ups' : 'Service requests'}</h1>
        </div>
        <a href={firstPage}>Refresh</a>
      </div>
      <form action="/ops" className="filters" method="get">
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
      </form>
      {!response?.ok ? (
        <p role="alert">
          {response?.status === 403 && transfers
            ? 'Sandbox finance is unavailable for this session.'
            : 'Unable to load this queue. Refresh to try again.'}
        </p>
      ) : (
        <QueueResults
          response={response}
          transfers={transfers}
          firstPage={firstPage}
          after={after}
        />
      )}
    </section>
  );
}

async function QueueResults({
  response,
  transfers,
  firstPage,
  after,
}: {
  response: Response;
  transfers: boolean;
  firstPage: string;
  after?: string;
}) {
  const { items, next } = await response.json();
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
        {after && <a href={firstPage}>First page</a>}
        {next && <a href={firstPage + '&after=' + encodeURIComponent(next)}>Next 25 →</a>}
      </nav>
    </>
  );
}
