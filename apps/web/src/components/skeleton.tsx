import type { ReactNode } from 'react';

export function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`skeleton ${className}`} />;
}

export function LoadingStatus({ children }: { children: ReactNode }) {
  return (
    <span className="sr-only" role="status">
      {children}
    </span>
  );
}

export function SkeletonRows({
  columns,
  rows = 4,
  stacked = 0,
}: {
  columns: number;
  rows?: number;
  stacked?: number;
}) {
  return Array.from({ length: rows }, (_, row) => (
    <tr key={row} aria-hidden="true" className="skeleton-row">
      {Array.from({ length: columns }, (_, column) => (
        <td key={column}>
          <Skeleton className={(row + column) % 3 === 0 ? 'skeleton-short' : ''} />
          {column < stacked && <Skeleton className="skeleton-short skeleton-secondary" />}
        </td>
      ))}
    </tr>
  ));
}

export function SkeletonFields({
  count,
  className = 'form-grid',
}: {
  count: number;
  className?: string;
}) {
  return (
    <div className={className} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="skeleton-field">
          <Skeleton className="skeleton-short" />
          <Skeleton className="skeleton-control" />
        </div>
      ))}
    </div>
  );
}
