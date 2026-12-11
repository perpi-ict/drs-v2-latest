import { useEffect, useState } from 'react';
import { PrinterIcon, ClockIcon } from '@heroicons/react/24/outline';
import { Notice } from '../../../../packages/ui/src';
import { api, shortOffice } from '../lib/api';
import { PageHeading } from '../components/page-heading';
import { LoadingStatus, Skeleton } from '../components/skeleton';
import { ReportTable, useFullReportPrint } from './report-table';
interface Metric {
  name: string;
  documents: number;
  averageDays?: number;
}
interface MetricsData {
  users: Metric[];
  offices: Metric[];
  officeTimes: Metric[];
  fastestUsers: Metric[];
  fastestOffice: Metric | null;
}
export function MetricsPage() {
  const [data, setData] = useState<MetricsData | null>(null),
    [error, setError] = useState('');
  const loading = !data && !error;
  const printing = useFullReportPrint();
  useEffect(() => {
    api<MetricsData>('/metrics')
      .then(setData)
      .catch((error) => setError(error.message));
  }, []);
  return (
    <>
      <PageHeading title="Productivity metrics">
        <button
          className="button button-outline print-action"
          onClick={() => window.print()}
          disabled={!data}
        >
          <PrinterIcon width={17} height={17} aria-hidden="true" />
          Print report
        </button>
      </PageHeading>
      {error && <Notice error>{error}</Notice>}
      {loading && <LoadingStatus>Loading metrics…</LoadingStatus>}
      {(loading || data?.fastestOffice) && (
        <section className="panel" aria-busy={loading}>
          <div className="panel-heading">
            <ClockIcon width={18} height={18} aria-hidden="true" />
            <h2>Fastest processing office this month</h2>
          </div>
          <div className="report-toolbar">
            {data?.fastestOffice ? (
              <>
                <strong>{shortOffice(data.fastestOffice.name)}</strong>
                <span>{data.fastestOffice.averageDays} avg. days</span>
                <span>{data.fastestOffice.documents} completed</span>
              </>
            ) : (
              <Skeleton className="skeleton-pagination" />
            )}
          </div>
        </section>
      )}
      <div className="report-grid">
        {(
          [
            ['Documents processed per user', data?.users, 'User', 'processedUserPage', false],
            [
              'Documents processed per office',
              data?.offices,
              'Office',
              'processedOfficePage',
              false,
            ],
            [
              'Average processing time per office',
              data?.officeTimes,
              'Office',
              'officeTimePage',
              true,
            ],
            ['Top 5 fastest users', data?.fastestUsers, 'User', 'fastestUserPage', true],
          ] as const
        ).map(([title, rows, group, pageParam, times]) => (
          <ReportTable
            key={pageParam}
            title={title}
            headings={
              times ? ['Rank', group, 'Avg. days', 'Documents'] : ['Rank', group, 'Documents']
            }
            rows={rows}
            rowKey={(row) => row.name}
            cells={(row, index) => (
              <>
                <td>{index + 1}</td>
                <td>{group === 'Office' ? shortOffice(row.name) : row.name}</td>
                {times && <td>{row.averageDays}</td>}
                <td>{row.documents}</td>
              </>
            )}
            pageParam={pageParam}
            pageSize={5}
            loading={loading}
            printing={printing}
          />
        ))}
      </div>
    </>
  );
}
