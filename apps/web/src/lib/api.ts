let csrfToken = '';
export const setCsrf = (value: string) => {
  csrfToken = value;
};
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData))
    headers.set('Content-Type', 'application/json');
  if (options.method && !['GET', 'HEAD'].includes(options.method))
    headers.set('X-CSRF-Token', csrfToken);
  const response = await fetch('/api/v1' + path, {
    ...options,
    headers,
    credentials: 'same-origin',
  });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && location.pathname !== '/login' && !path.startsWith('/auth/'))
      window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(value.message || 'The request could not be completed.', response.status);
  }
  return value;
}
export const shortOffice = (office: string | null) => {
  const names: Record<string, string> = {
    'Office of the Executive Director': 'OED',
    'Administrative and Finance Division': 'AFD',
    'Technical Advisory and Extension Division': 'TAED',
    'Research Development and Policy Utilization Division': 'RDPUD',
    'BAC (Bids and Awards Committee)': 'BAC',
  };
  return names[office || ''] || office || '—';
};
export const date = (value: string) =>
  new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'Asia/Manila' }).format(
    new Date(value),
  );
export const dateTime = (value: string) =>
  new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Manila',
  }).format(new Date(value));
export const safeLink = (value: string | null) =>
  value && /^https?:\/\//i.test(value) ? value : undefined;
export const statusClass = (status: string) =>
  ({
    Pending: 'pending',
    Received: 'received',
    'In Progress': 'progress',
    'Forward to': 'forward',
    'Return to Sender': 'returned',
    Completed: 'completed',
    Archived: 'archived',
  })[status] || 'archived';
