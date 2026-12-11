import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { PrinterIcon } from '@heroicons/react/24/outline';
import type { DocumentDetail } from '@perpi/contracts';
import { api, dateTime } from '../lib/api';
import { Notice } from '../../../../packages/ui/src';
import { LoadingStatus, Skeleton, SkeletonFields } from '../components/skeleton';
import { BrandLockup } from '../components/brand-lockup';
export function PrintSlip() {
  const { routing = '' } = useParams(),
    [data, setData] = useState<DocumentDetail | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    api<DocumentDetail>('/documents/' + encodeURIComponent(routing))
      .then(setData)
      .catch((error) => setError(error.message));
  }, [routing]);
  const doc = data?.document;
  return (
    <main className="print-page">
      <div className="print-toolbar">
        <button className="button button-primary" onClick={() => window.print()} disabled={!doc}>
          <PrinterIcon width={18} height={18} aria-hidden="true" />
          Print slip
        </button>
      </div>
      {error && <Notice error>{error}</Notice>}
      {!doc && !error && (
        <>
          <LoadingStatus>Loading routing slip…</LoadingStatus>
          <div className="routing-slip slip-skeleton" aria-busy="true">
            <div className="print-letterhead">
              <BrandLockup decorative />
              <Skeleton className="skeleton-short" />
            </div>
            <SkeletonFields count={6} />
          </div>
        </>
      )}
      {doc && (
        <article className="routing-slip">
          <header className="print-letterhead">
            <BrandLockup />
            <div>
              <h1>DOCUMENT ROUTING SLIP</h1>
              <strong>DRMS No.: {routing}</strong>
            </div>
          </header>
          <dl className="print-fields">
            <div>
              <dt>From office</dt>
              <dd>{doc.fromOffice}</dd>
            </div>
            <div>
              <dt>To office</dt>
              <dd>{doc.toOffice}</dd>
            </div>
            <div>
              <dt>Initiated by</dt>
              <dd>{doc.initiatedBy}</dd>
            </div>
            <div>
              <dt>Document type</dt>
              <dd>{doc.docType}</dd>
            </div>
            <div>
              <dt>Details</dt>
              <dd className="preserve-lines">{doc.details}</dd>
            </div>
            <div>
              <dt>Purpose</dt>
              <dd className="preserve-lines">{doc.purpose}</dd>
            </div>
            {doc.ccOffices.length > 0 && (
              <div>
                <dt>CC</dt>
                <dd>{doc.ccOffices.join(', ')}</dd>
              </div>
            )}
            {doc.attnUsers.length > 0 && (
              <div>
                <dt>ATTN</dt>
                <dd>{doc.attnUsers.join(', ')}</dd>
              </div>
            )}
            <div>
              <dt>Status</dt>
              <dd>{doc.statusLabel}</dd>
            </div>
          </dl>
          <table>
            <caption>ROUTING HISTORY</caption>
            <thead>
              <tr>
                <th>Date</th>
                <th>Office</th>
                <th>Name</th>
                <th>Action / Comments</th>
              </tr>
            </thead>
            <tbody>
              {[...(data?.history || [])].reverse().map((entry) => (
                <tr key={entry.id}>
                  <td>{dateTime(entry.changeDate)}</td>
                  <td>{entry.fromOffice}</td>
                  <td>{entry.initiatedBy}</td>
                  <td>
                    {entry.changeType === 'Feedback' ? 'Feedback' : entry.status}
                    {entry.details && <div>{entry.details}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <footer className="print-footer">
            <img
              src={'/api/v1/documents/' + encodeURIComponent(routing) + '/qr'}
              alt="Document verification QR code"
            />
            <span>{routing}</span>
          </footer>
        </article>
      )}
    </main>
  );
}
