import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShieldCheckIcon, LockClosedIcon } from '@heroicons/react/24/outline';
import { api, statusClass } from '../lib/api';
import { Notice } from '../../../../packages/ui/src';
import { LoadingStatus, SkeletonFields } from '../components/skeleton';
import { BrandLockup } from '../components/brand-lockup';
export function VerifyDocument() {
  const [params] = useSearchParams();
  const routing = params.get('routing_number') || '';
  return <VerificationResult key={routing} routing={routing} />;
}
function VerificationResult({ routing }: { routing: string }) {
  const [data, setData] = useState<any>(null),
    [error, setError] = useState('');
  useEffect(() => {
    if (!routing) {
      setError('Routing number not provided.');
      return;
    }
    api('/verify/' + encodeURIComponent(routing))
      .then(setData)
      .catch((error) => setError(error.message));
  }, [routing]);
  return (
    <main className="verification-page">
      <section className="verification-card">
        <header>
          <BrandLockup />
          <h1>Document Verification</h1>
        </header>
        {error && <Notice error>{error}</Notice>}
        {data?.requiresSignIn ? (
          <>
            <LockClosedIcon className="verification-icon" aria-hidden="true" />
            <Link
              className="button button-primary"
              to={'/login?next=' + encodeURIComponent('/documents/' + encodeURIComponent(routing))}
            >
              Sign in
            </Link>
          </>
        ) : data?.valid ? (
          <>
            <ShieldCheckIcon className="verification-icon" aria-hidden="true" />
            <h2>Verified document</h2>
            <dl>
              <div>
                <dt>Routing number</dt>
                <dd>{data.routingNumber}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>
                  <span className={'status-badge ' + statusClass(data.status)}>{data.status}</span>
                </dd>
              </div>
            </dl>
            <Link
              className="button button-outline"
              to={'/login?next=' + encodeURIComponent('/documents/' + encodeURIComponent(routing))}
            >
              Sign in
            </Link>
          </>
        ) : (
          !error && (
            <>
              <LoadingStatus>Checking document…</LoadingStatus>
              <div aria-busy="true">
                <SkeletonFields count={2} />
              </div>
            </>
          )
        )}
      </section>
    </main>
  );
}
