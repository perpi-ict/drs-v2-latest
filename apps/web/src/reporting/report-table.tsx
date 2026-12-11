import { useEffect, useState, type Key, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { SkeletonRows } from '../components/skeleton';

export function useFullReportPrint() {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
  return printing;
}

export function ReportTable<Row>({
  title,
  headings,
  rows,
  rowKey,
  cells,
  pageParam,
  pageSize,
  loading,
  printing,
}: {
  title: string;
  headings: readonly string[];
  rows: readonly Row[] | undefined;
  rowKey: (row: Row) => Key;
  cells: (row: Row, index: number) => ReactNode;
  pageParam: string;
  pageSize: number;
  loading: boolean;
  printing: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const total = rows?.length ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const requested = Number(params.get(pageParam));
  const page = Math.min(pages, Number.isSafeInteger(requested) && requested > 0 ? requested : 1);
  const offset = (page - 1) * pageSize;
  const visible = printing ? rows : rows?.slice(offset, offset + pageSize);

  function goToPage(target: number) {
    const next = new URLSearchParams(params);
    if (target > 1) next.set(pageParam, String(target));
    else next.delete(pageParam);
    setParams(next, { replace: true, preventScrollReset: true });
  }

  return (
    <section className="panel report-table" aria-label={title}>
      <div className="panel-heading">
        <h2>{title}</h2>
      </div>
      <div className="table-scroll" role="region" aria-label={title + ' table'} tabIndex={0}>
        <table aria-label={title} aria-busy={loading}>
          <thead>
            <tr>
              {headings.map((heading) => (
                <th key={heading} scope="col">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && <SkeletonRows columns={headings.length} rows={Math.min(pageSize, 5)} />}
            {!loading &&
              visible?.map((row, index) => (
                <tr key={rowKey(row)}>{cells(row, (printing ? 0 : offset) + index)}</tr>
              ))}
            {!loading && rows?.length === 0 && (
              <tr>
                <td className="empty-state" colSpan={headings.length}>
                  No records found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {!loading && total > 0 && !printing && (
        <nav className="pagination report-pager" aria-label={title + ' pages'}>
          <span aria-live="polite">
            {offset + 1}–{Math.min(offset + pageSize, total)} of {total.toLocaleString()}
          </span>
          <div>
            <button
              className="button button-outline"
              type="button"
              aria-label="Previous page"
              disabled={page === 1}
              onClick={() => goToPage(page - 1)}
            >
              <ChevronLeftIcon width={16} height={16} aria-hidden="true" />
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button
              className="button button-outline"
              type="button"
              aria-label="Next page"
              disabled={page === pages}
              onClick={() => goToPage(page + 1)}
            >
              <ChevronRightIcon width={16} height={16} aria-hidden="true" />
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}
