import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChatBubbleLeftRightIcon, DocumentTextIcon } from '@heroicons/react/24/outline';
import type { PersonalActivity } from '@perpi/contracts';
import { Notice } from '../../../../packages/ui/src';
import { PageHeading } from '../components/page-heading';
import { LoadingStatus, Skeleton, SkeletonRows } from '../components/skeleton';
import { api, date, dateTime, statusClass } from '../lib/api';

function activityLink(routing: string, section = '') {
  return '/documents/' + encodeURIComponent(routing) + section;
}

export function MyActivity() {
  const [data, setData] = useState<PersonalActivity | null>(null);
  const [error, setError] = useState('');
  const loading = !data && !error;
  useEffect(() => {
    const controller = new AbortController();
    api<PersonalActivity>('/my-activity', { signal: controller.signal })
      .then(setData)
      .catch((failure) => {
        if (failure.name !== 'AbortError') setError(failure.message);
      });
    return () => controller.abort();
  }, []);
  return (
    <>
      <PageHeading title="My Activity" />
      {error && <Notice error>{error}</Notice>}
      {loading && <LoadingStatus>Loading your activity…</LoadingStatus>}
      <section className="report-summary" aria-label="My activity summary" aria-busy={loading}>
        {(
          [
            ['Documents sent', data?.sent],
            ['Open', data?.open],
            ['Completed', data?.completed],
            ['Archived', data?.archived],
            ['Feedback received', data?.feedbackCount],
          ] as const
        ).map(([label, value]) => (
          <div className="report-stat" key={label}>
            <span>{label}</span>
            <strong>
              {loading ? (
                <Skeleton className="skeleton-number" />
              ) : (
                (value?.toLocaleString() ?? '—')
              )}
            </strong>
          </div>
        ))}
      </section>
      {data?.adoption && (
        <section className="panel report-breakdown" aria-label="My digital adoption this month">
          <div className="panel-heading">
            <h2>My digital adoption</h2>
            <span className="count">{data.adoption.month}</span>
          </div>
          <dl>
            <div>
              <dt>Sent with digital files or links</dt>
              <dd>
                {data.adoption.counts.digital} of {data.adoption.counts.sent}
              </dd>
            </div>
            <div>
              <dt>DRS actions</dt>
              <dd>{data.adoption.counts.actions}</dd>
            </div>
            <div>
              <dt>Paperless completions</dt>
              <dd>{data.adoption.counts.paperless}</dd>
            </div>
            <div>
              <dt>Completions using paper</dt>
              <dd>{data.adoption.counts.paperUsed}</dd>
            </div>
            <div>
              <dt>Paper use unknown</dt>
              <dd>
                {data.adoption.counts.completed -
                  data.adoption.counts.paperless -
                  data.adoption.counts.paperUsed}
              </dd>
            </div>
          </dl>
        </section>
      )}
      {!!data?.statuses.length && (
        <section className="panel report-breakdown" aria-label="Status of documents I sent">
          <div className="panel-heading">
            <h2>Status of documents I sent</h2>
          </div>
          <dl>
            {data.statuses.map(({ status, count }) => (
              <div key={status}>
                <dt>{status}</dt>
                <dd>
                  <span className="breakdown-track" aria-hidden="true">
                    <span style={{ width: (count / data.sent) * 100 + '%' }} />
                  </span>
                  <strong>{count.toLocaleString()}</strong>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <div className="report-grid">
        <section className="panel">
          <div className="panel-heading">
            <DocumentTextIcon width={18} height={18} aria-hidden="true" />
            <h2>Recent documents I sent</h2>
          </div>
          <div
            className="table-scroll"
            role="region"
            aria-label="Recent documents table"
            tabIndex={0}
          >
            <table aria-label="Recent documents I sent" aria-busy={loading}>
              <thead>
                <tr>
                  <th scope="col">Routing number</th>
                  <th scope="col">Status</th>
                  <th scope="col">Sent</th>
                </tr>
              </thead>
              <tbody>
                {loading && <SkeletonRows columns={3} />}
                {data?.recent.map((row) => (
                  <tr key={row.routingNumber}>
                    <td>
                      <Link
                        to={activityLink(row.routingNumber)}
                        state={{ returnTo: '/my-activity' }}
                      >
                        {row.routingNumber}
                      </Link>
                    </td>
                    <td>
                      <span className={'status-badge ' + statusClass(row.status)}>
                        {row.statusLabel}
                      </span>
                    </td>
                    <td>{date(row.createdAt)}</td>
                  </tr>
                ))}
                {data?.recent.length === 0 && (
                  <tr>
                    <td className="empty-state" colSpan={3}>
                      No documents sent yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        <section className="panel" aria-busy={loading}>
          <div className="panel-heading">
            <ChatBubbleLeftRightIcon width={18} height={18} aria-hidden="true" />
            <h2>Recent feedback received</h2>
          </div>
          {loading && (
            <div className="form-stack">
              <Skeleton />
              <Skeleton />
              <Skeleton />
            </div>
          )}
          {data?.feedback.length === 0 && <p className="empty-state">No feedback received yet.</p>}
          {data && data.feedback.length > 0 && (
            <ul className="activity-feedback">
              {data.feedback.map((note) => (
                <li key={note.id}>
                  <Link
                    to={activityLink(note.routingNumber, '?section=history')}
                    state={{ returnTo: '/my-activity' }}
                  >
                    {note.routingNumber}
                  </Link>
                  <span className="cell-secondary">
                    {note.author} · {dateTime(note.date)}
                  </span>
                  <p className="preserve-lines">{note.comments}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
