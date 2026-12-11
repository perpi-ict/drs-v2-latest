import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PrinterIcon } from '@heroicons/react/24/outline';
import type { AdoptionCounts, AdoptionReport } from '@perpi/contracts';
import { Notice } from '../../../../packages/ui/src';
import { LoadingStatus, Skeleton } from '../components/skeleton';
import { api } from '../lib/api';
import { ReportTable, useFullReportPrint } from './report-table';

const count = (value: number) => value.toLocaleString();
const ratio = (top: number, bottom: number) => `${count(top)}/${count(bottom)}`;
const percent = (top: number, bottom: number) =>
  bottom ? Math.round((top / bottom) * 100) + '%' : '—';
const headings = [
  'Sent',
  'With digital files or links',
  'DRS actions',
  'Completed',
  'Paperless',
  'Paper used',
  'Unknown',
  'Paperless share',
];

function CountCells({ value }: { value: AdoptionCounts }) {
  return (
    <>
      <td>{count(value.sent)}</td>
      <td>{ratio(value.digital, value.sent)}</td>
      <td>{count(value.actions)}</td>
      <td>{count(value.completed)}</td>
      <td>{count(value.paperless)}</td>
      <td>{count(value.paperUsed)}</td>
      <td>{count(value.completed - value.paperless - value.paperUsed)}</td>
      <td>{percent(value.paperless, value.paperless + value.paperUsed)}</td>
    </>
  );
}

export function DigitalAdoption() {
  const [params, setParams] = useSearchParams();
  const month = params.get('month') ?? '';
  const group = params.get('adoptionGroup') === 'user' ? 'user' : 'office';
  const printing = useFullReportPrint();
  const [report, setReport] = useState<AdoptionReport | null>(null);
  const [loadedMonth, setLoadedMonth] = useState<string | null>(null);
  const [error, setError] = useState('');
  const loading = loadedMonth !== month;
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api<AdoptionReport>('/adoption' + (month ? '?' + new URLSearchParams({ month }) : ''), {
      signal: controller.signal,
    })
      .then(setReport)
      .catch((failure) => {
        if (failure.name !== 'AbortError') {
          setReport(null);
          setError(failure.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadedMonth(month);
      });
    return () => controller.abort();
  }, [month]);

  function update(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    if (name === 'month') {
      next.delete('adoptionOfficePage');
      next.delete('adoptionUserPage');
    }
    setParams(next, { replace: true });
  }
  const data = loading ? null : report;
  const total = data?.total;
  const classified = (total?.paperless ?? 0) + (total?.paperUsed ?? 0);
  return (
    <>
      {error && !loading && <Notice error>{error}</Notice>}
      {loading && <LoadingStatus>Loading digital adoption…</LoadingStatus>}
      <section className="panel report-toolbar adoption-toolbar">
        <label className="filter-field">
          Month
          <input
            type="month"
            value={month || report?.month || ''}
            onChange={(event) => update('month', event.target.value)}
          />
        </label>
        <label className="filter-field">
          Group by
          <select value={group} onChange={(event) => update('adoptionGroup', event.target.value)}>
            <option value="office">Department</option>
            <option value="user">User</option>
          </select>
        </label>
        <button
          type="button"
          className="button button-outline print-action"
          onClick={() => window.print()}
          disabled={!data}
        >
          <PrinterIcon width={17} height={17} aria-hidden="true" /> Print tracker
        </button>
      </section>
      <p className="adoption-definition">
        Active staff sent a document or recorded an action this month. Paperless share uses
        completions with known paper use.
      </p>
      {printing && data && <p>Reporting month {data.month}</p>}
      <section
        className="report-summary adoption-summary"
        aria-label="Digital adoption summary"
        aria-busy={loading}
      >
        {[
          ['Active staff', total && ratio(total.activeStaff, total.eligibleStaff)],
          ['Sent with digital files or links', total && ratio(total.digital, total.sent)],
          [
            'Paperless share of classified completions',
            total && percent(total.paperless, classified),
          ],
          ['Completions with paper use recorded', total && ratio(classified, total.completed)],
        ].map(([label, value]) => (
          <div className="report-stat" key={label}>
            <span>{label}</span>
            <strong>{loading ? <Skeleton className="skeleton-number" /> : (value ?? '—')}</strong>
          </div>
        ))}
      </section>
      {(group === 'office' || printing) && (
        <ReportTable
          title="Digital adoption by department"
          headings={['Department', 'Active staff', ...headings]}
          rows={data?.offices}
          rowKey={(row) => row.office}
          cells={(row) => (
            <>
              <td>{row.office}</td>
              <td>{ratio(row.activeStaff, row.eligibleStaff)}</td>
              <CountCells value={row} />
            </>
          )}
          pageParam="adoptionOfficePage"
          pageSize={8}
          loading={loading}
          printing={printing}
        />
      )}
      {(group === 'user' || printing) && (
        <ReportTable
          title="Digital adoption by user"
          headings={['User', ...headings]}
          rows={data?.users}
          rowKey={(row) => row.id}
          cells={(row) => (
            <>
              <td>
                {row.name}
                <span className="cell-secondary">{row.office}</span>
              </td>
              <CountCells value={row} />
            </>
          )}
          pageParam="adoptionUserPage"
          pageSize={8}
          loading={loading}
          printing={printing}
        />
      )}
    </>
  );
}
