import type { ReactNode } from 'react';

export function PageHeading({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div className="heading-title">
        <h1>{title}</h1>
        {subtitle && <div className="routing-heading">{subtitle}</div>}
      </div>
      {children}
    </header>
  );
}
