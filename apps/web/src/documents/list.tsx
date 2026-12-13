import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  MagnifyingGlassIcon,
  AdjustmentsHorizontalIcon,
  ArrowPathIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  LockClosedIcon,
  ArrowRightIcon,
  PaperAirplaneIcon,
} from '@heroicons/react/24/outline';
import {
  ClockIcon,
  ArrowUturnLeftIcon,
  InboxArrowDownIcon,
  ClipboardDocumentListIcon,
  CheckCircleIcon,
  RectangleStackIcon,
} from '@heroicons/react/24/solid';
import type { DocumentList, Lookups } from '@perpi/contracts';
import { Notice } from '../../../../packages/ui/src';
import { api, date, shortOffice, statusClass } from '../lib/api';
import { PageHeading } from '../components/page-heading';
import { LoadingStatus, Skeleton, SkeletonRows } from '../components/skeleton';
export function DocumentListPage({ archive = false }: { archive?: boolean }) {
  const [params, setParams] = useSearchParams(),
    [data, setData] = useState<DocumentList | null>(null),
    [lookups, setLookups] = useState<Lookups | null>(null),
    [error, setError] = useState(''),
    [listError, setListError] = useState(''),
    [loading, setLoading] = useState(true),
    [more, setMore] = useState(false);
  const query = params.toString();
  const returnTo = (archive ? '/archive' : '/') + (query ? '?' + query : '');
  useEffect(() => {
    api<Lookups>('/lookups')
      .then(setLookups)
      .catch((error) => setError(error.message));
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setListError('');
    api<DocumentList>('/documents?' + query + '&archive=' + archive, { signal: controller.signal })
      .then((value) => {
        if (!Array.isArray(value.items) || typeof value.total !== 'number') {
          throw new Error('Unable to load documents. Try again.');
        }
        setData(value);
      })
      .catch((error) => {
        if (error.name !== 'AbortError') setListError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, archive]);
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  }
  return (
    <>
      <PageHeading title={archive ? 'Archive' : 'Dashboard'}>
        <Link className="button button-primary" to="/send">
          <PaperAirplaneIcon width={18} height={18} aria-hidden="true" />
          Send Document
        </Link>
      </PageHeading>
      {error && <Notice error>{error}</Notice>}
      {listError && <Notice error>{listError}</Notice>}
      {loading && <LoadingStatus>Loading documents…</LoadingStatus>}
      {!archive && (
        <section
          className="summary-grid"
          aria-label="Document summary"
          aria-busy={loading && !data}
        >
          {[
            { key: 'Pending', label: 'Pending', Icon: ClockIcon },
            { key: 'Return to Sender', label: 'Return to Sender', Icon: ArrowUturnLeftIcon },
            { key: 'Received', label: 'Received', Icon: InboxArrowDownIcon },
            { key: 'In Progress', label: 'In Progress', Icon: ClipboardDocumentListIcon },
            { key: 'Completed', label: 'Completed', Icon: CheckCircleIcon },
            { key: 'Active', label: 'Total active', Icon: RectangleStackIcon },
          ].map(({ key, label, Icon }) => (
            <button
              key={key}
              data-status={key}
              className={'summary-item ' + (params.get('status') === key ? 'selected' : '')}
              disabled={!data}
              onClick={() => {
                if (key === 'Completed') {
                  setParams({ status: 'Completed' });
                  location.assign('/archive?status=Completed');
                } else filter('status', key === 'Active' ? '' : key);
              }}
            >
              <span className="summary-icon" aria-hidden="true">
                <Icon width={24} height={24} />
              </span>
              <span className="summary-label">{label}</span>
              <strong>
                {loading && !data ? (
                  <Skeleton className="skeleton-number" />
                ) : data ? (
                  (data.summary[key] ?? 0).toLocaleString()
                ) : (
                  '—'
                )}
              </strong>
            </button>
          ))}
        </section>
      )}
      <section className="panel">
        <div className="toolbar">
          <div className="search-box">
            <MagnifyingGlassIcon width={19} height={19} aria-hidden="true" />
            <input
              aria-label="Search documents"
              type="search"
              placeholder="Search documents"
              value={params.get('search') || ''}
              onChange={(event) => filter('search', event.target.value)}
            />
          </div>
          <label className="filter-field">
            Status
            <select
              value={params.get('status') || ''}
              onChange={(event) => filter('status', event.target.value)}
            >
              <option value="">All Statuses</option>
              {(archive
                ? ['Completed', 'Archived']
                : ['Pending', 'Received', 'In Progress', 'Forward to', 'Return to Sender']
              ).map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
          <button
            className="button button-outline"
            onClick={() => setMore(!more)}
            aria-expanded={more}
            aria-controls="additional-filters"
          >
            <AdjustmentsHorizontalIcon width={17} height={17} aria-hidden="true" />
            Filters
          </button>
          <button className="button button-quiet" onClick={() => setParams({})}>
            <ArrowPathIcon width={16} height={16} aria-hidden="true" />
            Reset
          </button>
        </div>
        {more && (
          <div className="additional-filters" id="additional-filters">
            <label className="filter-field">
              Office
              <select
                value={params.get('office') || ''}
                onChange={(event) => filter('office', event.target.value)}
              >
                <option value="">All Offices</option>
                {lookups?.offices.map((office) => (
                  <option key={office}>{office}</option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              Document type
              <select
                value={params.get('docType') || ''}
                onChange={(event) => filter('docType', event.target.value)}
              >
                <option value="">All Types</option>
                {lookups?.documentTypes.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              Tags
              <select
                value={params.get('tags') || ''}
                onChange={(event) => filter('tags', event.target.value)}
              >
                <option value="">All Tags</option>
                {['For Signature', 'For Review', 'FYI'].map((tag) => (
                  <option key={tag}>{tag}</option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              From
              <input
                type="date"
                value={params.get('from') || ''}
                onChange={(event) => filter('from', event.target.value)}
              />
            </label>
            <label className="filter-field">
              To
              <input
                type="date"
                value={params.get('to') || ''}
                onChange={(event) => filter('to', event.target.value)}
              />
            </label>
          </div>
        )}
        <div className="panel-heading">
          <h2>Documents</h2>
          {loading ? (
            <Skeleton className="skeleton-count" />
          ) : (
            data && !listError && <span className="count">{data.total.toLocaleString()}</span>
          )}
        </div>
        <div className="table-scroll">
          <table className="documents-table" aria-busy={loading}>
            <caption className="sr-only">
              {archive ? 'Archived and completed documents' : 'Active documents'}
            </caption>
            <colgroup>
              <col className="routing-column" />
              <col className="document-column" />
              <col className="office-column" span={2} />
              <col className="status-column" />
              <col className="days-column" />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th>Routing number</th>
                <th>Document</th>
                <th>From</th>
                <th>To</th>
                <th>Status</th>
                <th className="days-cell">Days</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <SkeletonRows columns={7} rows={Math.max(1, data?.items.length || 6)} stacked={2} />
              )}
              {!loading &&
                !listError &&
                data?.items.map((document) => (
                  <tr key={document.id}>
                    <td className="routing-cell">
                      <Link
                        to={'/documents/' + encodeURIComponent(document.routingNumber)}
                        state={{ returnTo }}
                      >
                        {document.routingNumber}
                      </Link>
                      <span className="cell-secondary">{date(document.createdAt)}</span>
                      {document.unread && <span className="unread-label">Unread</span>}
                    </td>
                    <td className="document-cell">
                      <span className="document-type">
                        {document.isPrivate && (
                          <LockClosedIcon
                            width={14}
                            height={14}
                            aria-hidden={false}
                            role="img"
                            aria-label="Private"
                          />
                        )}
                        {document.docType}
                      </span>
                      <span className="document-description">{document.details || '—'}</span>
                      {document.tags && <span className="tag">{document.tags}</span>}
                    </td>
                    <td title={document.fromOffice}>{shortOffice(document.fromOffice)}</td>
                    <td title={document.toOffice || ''}>
                      {shortOffice(document.toOffice)}
                      {document.ccOffices.length > 0 && (
                        <span className="cell-secondary">
                          CC: {document.ccOffices.map(shortOffice).join(', ')}
                        </span>
                      )}
                    </td>
                    <td>
                      <span
                        className={'status-badge ' + statusClass(document.status)}
                        title={document.rawStatus || ''}
                      >
                        {document.statusLabel}
                      </span>
                    </td>
                    <td className="days-cell">{document.daysPending}</td>
                    <td>
                      <Link
                        className="button button-quiet"
                        to={
                          '/documents/' +
                          encodeURIComponent(document.routingNumber) +
                          (!document.needsResponse && document.hasReplies ? '?section=history' : '')
                        }
                        state={{ returnTo }}
                      >
                        {document.needsResponse
                          ? 'Respond'
                          : document.hasReplies
                            ? 'View replies'
                            : 'View'}
                        <ArrowRightIcon width={16} height={16} aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              {!loading && !listError && data?.items.length === 0 && (
                <tr>
                  <td colSpan={7} className="empty-state">
                    No documents found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="pagination">
          <span>
            {loading ? (
              <Skeleton className="skeleton-pagination" />
            ) : listError ? (
              '—'
            ) : data?.total ? (
              `${(data.page - 1) * data.pageSize + 1}–${Math.min(data.page * data.pageSize, data.total)} of ${data.total}`
            ) : (
              '0 documents'
            )}
          </span>
          <div>
            <button
              className="button button-outline"
              aria-label="Previous page"
              disabled={loading || !!listError || !data || data.page === 1}
              onClick={() => filter('page', String((data?.page || 1) - 1))}
            >
              <ChevronLeftIcon width={17} height={17} />
            </button>
            <span>Page {params.get('page') || 1}</span>
            <button
              className="button button-outline"
              aria-label="Next page"
              disabled={loading || !!listError || !data || data.page * data.pageSize >= data.total}
              onClick={() => filter('page', String((data?.page || 1) + 1))}
            >
              <ChevronRightIcon width={17} height={17} />
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
