import type { DocumentRecord } from '@perpi/contracts';
import { Skeleton } from '../components/skeleton';

const statuses = [
  'Pending',
  'Received',
  'In Progress',
  'Forward to',
  'Return to Sender',
  'Completed',
  'Archived',
];
const ages = ['0–7 days', '8–14 days', '15–30 days', '31+ days'];

function Breakdown({
  title,
  rows,
  loading,
}: {
  title: string;
  rows: readonly (readonly [string, number])[] | undefined;
  loading: boolean;
}) {
  const max = Math.max(1, ...(rows?.map(([, count]) => count) ?? []));
  return (
    <section className="panel report-breakdown" aria-busy={loading}>
      <div className="panel-heading">
        <h2>{title}</h2>
      </div>
      {loading ? (
        <div className="form-stack">
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </div>
      ) : (
        rows && (
          <dl>
            {rows.map(([label, count]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <span className="breakdown-track" aria-hidden="true">
                    <span style={{ width: (count / max) * 100 + '%' }} />
                  </span>
                  <strong>{count.toLocaleString()}</strong>
                </dd>
              </div>
            ))}
          </dl>
        )
      )}
    </section>
  );
}

export function ReportInsights({
  rows,
  loading,
}: {
  rows?: readonly DocumentRecord[];
  loading: boolean;
}) {
  const counts = new Map(statuses.map((status) => [status, 0]));
  const ageCounts = [0, 0, 0, 0];
  for (const row of rows ?? []) {
    const status = counts.has(row.status) ? row.status : 'Other';
    counts.set(status, (counts.get(status) ?? 0) + 1);
    if (row.status !== 'Completed' && row.status !== 'Archived') {
      const index =
        row.daysPending <= 7 ? 0 : row.daysPending <= 14 ? 1 : row.daysPending <= 30 ? 2 : 3;
      ageCounts[index]++;
    }
  }
  return (
    <div className="report-grid">
      <Breakdown title="Documents by status" rows={rows && [...counts]} loading={loading} />
      <Breakdown
        title="Age of open documents"
        rows={rows && ages.map((label, index) => [label, ageCounts[index]] as const)}
        loading={loading}
      />
    </div>
  );
}
