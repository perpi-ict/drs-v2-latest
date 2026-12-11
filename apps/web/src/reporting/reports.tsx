import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PrinterIcon, ArrowDownTrayIcon } from '@heroicons/react/24/outline';
import type { Reports } from '@perpi/contracts';
import { api, date, shortOffice, statusClass } from '../lib/api';
import { PageHeading } from '../components/page-heading';
import { LoadingStatus, Skeleton } from '../components/skeleton';
import { ReportTable, useFullReportPrint } from './report-table';
import { ReportInsights } from './report-insights';
import { DigitalAdoption } from './digital-adoption';
import { Notice } from '../../../../packages/ui/src';
const views = [
  ['overview', 'Overview'],
  ['office', 'By office'],
  ['user', 'By user'],
  ['documents', 'Documents'],
  ['adoption', 'Digital adoption'],
] as const;

export function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const printing = useFullReportPrint();
  const view = views.find(([key]) => key === params.get('view'))?.[0] ?? 'overview';
  const adoption = view === 'adoption';
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  const [data, setData] = useState<Reports | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  useEffect(() => {
    if (adoption) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api<Reports>('/reports?' + new URLSearchParams({ from, to }), { signal: controller.signal })
      .then(setData)
      .catch((error) => {
        if (error.name !== 'AbortError') setError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [from, to, adoption]);
  function csv() {
    if (!data) return;
    const encode = (value: unknown) =>
      '"' +
      String(value ?? '')
        .replace(/^[=+@-]/, "'$&")
        .replaceAll('"', '""') +
      '"';
    const rows = [
      [
        'Routing number',
        'Document type',
        'From office',
        'To office',
        'Status',
        'Created',
        'Details',
        'Purpose',
      ],
      ...data.documents.map((doc) => [
        doc.routingNumber,
        doc.docType,
        doc.fromOffice,
        doc.toOffice,
        doc.statusLabel,
        doc.createdAt,
        doc.details,
        doc.purpose,
      ]),
    ];
    const url = URL.createObjectURL(
      new Blob(['\uFEFF' + rows.map((row) => row.map(encode).join(',')).join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'PERPI-DRS-Reports.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
  const report = !loading && !error ? data : null;
  return (
    <>
      <PageHeading title="Reports">
        {!adoption && (
          <div className="heading-actions">
            <button
              className="button button-outline"
              onClick={() => window.print()}
              disabled={loading || !!error || !data}
            >
              <PrinterIcon width={17} height={17} aria-hidden="true" />
              Print report
            </button>
            <button
              className="button button-outline"
              onClick={csv}
              disabled={loading || !!error || !data}
            >
              <ArrowDownTrayIcon width={17} height={17} aria-hidden="true" />
              Export CSV
            </button>
          </div>
        )}
      </PageHeading>
      {!adoption && (from || to) && printing && (
        <p>{[from && 'From ' + from, to && 'To ' + to].filter(Boolean).join(' · ')}</p>
      )}
      {!adoption && error && <Notice error>{error}</Notice>}
      {!adoption && loading && <LoadingStatus>Loading reports…</LoadingStatus>}
      {!adoption && (
        <section className="panel report-toolbar">
          <label className="filter-field">
            From
            <input
              type="date"
              value={from}
              onChange={(event) =>
                setParams({ view, from: event.target.value, to }, { replace: true })
              }
            />
          </label>
          <label className="filter-field">
            To
            <input
              type="date"
              value={to}
              onChange={(event) =>
                setParams({ view, from, to: event.target.value }, { replace: true })
              }
            />
          </label>
        </section>
      )}
      <nav className="report-views" aria-label="Report views">
        {views.map(([key, label]) => {
          const next = new URLSearchParams(params);
          next.set('view', key);
          return (
            <Link
              key={key}
              to={'/reports?' + next}
              aria-current={view === key ? 'page' : undefined}
            >
              {label}
            </Link>
          );
        })}
      </nav>
      {adoption && <DigitalAdoption />}
      {!adoption && (
        <>
          {(view === 'overview' || printing) && (
            <>
              <section className="report-summary" aria-busy={loading}>
                {[
                  ['Total documents', data?.total],
                  ['Open', data?.active],
                  ['Completed', data?.completed],
                  ['Archived', data?.archived],
                  ['Average processing days', data?.averageDays],
                ].map(([label, count]) => (
                  <div key={label} className="report-stat">
                    <span>{label}</span>
                    <strong>
                      {loading ? (
                        <Skeleton className="skeleton-number" />
                      ) : !error && typeof count === 'number' ? (
                        count.toLocaleString()
                      ) : (
                        '—'
                      )}
                    </strong>
                  </div>
                ))}
              </section>
              <ReportInsights rows={report?.documents} loading={loading} />
            </>
          )}
          {(['office', 'user'] as const).map((group) => {
            if (!printing && view !== group) return null;
            const isOffice = group === 'office';
            return (
              <ReportTable
                key={group}
                title={isOffice ? 'Documents per office' : 'Documents per user'}
                headings={[isOffice ? 'Office' : 'Name', 'Total', 'Completed']}
                rows={isOffice ? report?.offices : report?.users}
                rowKey={(row) => row.name}
                cells={(row) => (
                  <>
                    <td>{row.name}</td>
                    <td>{row.total}</td>
                    <td>{row.completed}</td>
                  </>
                )}
                pageParam={group + 'Page'}
                pageSize={8}
                loading={loading}
                printing={printing}
              />
            );
          })}
          {(view === 'documents' || printing) && (
            <ReportTable
              title="Documents"
              headings={['Routing number', 'Document type', 'From', 'To', 'Status', 'Date']}
              rows={report?.documents}
              rowKey={(doc) => doc.id}
              cells={(doc) => (
                <>
                  <td>
                    <Link
                      to={'/documents/' + encodeURIComponent(doc.routingNumber)}
                      state={{ returnTo: '/reports?' + params.toString() }}
                    >
                      {doc.routingNumber}
                    </Link>
                  </td>
                  <td>{doc.docType}</td>
                  <td>{shortOffice(doc.fromOffice)}</td>
                  <td>{shortOffice(doc.toOffice)}</td>
                  <td>
                    <span className={'status-badge ' + statusClass(doc.status)}>
                      {doc.statusLabel}
                    </span>
                  </td>
                  <td>{date(doc.createdAt)}</td>
                </>
              )}
              pageParam="documentPage"
              pageSize={10}
              loading={loading}
              printing={printing}
            />
          )}
        </>
      )}
    </>
  );
}
