import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRightEndOnRectangleIcon } from '@heroicons/react/24/outline';
import { Notice } from '../../../../packages/ui/src';
import { useSession } from './session';
import { BrandLockup } from '../components/brand-lockup';
export function Login() {
  const { user, login } = useSession(),
    navigate = useNavigate(),
    [params] = useSearchParams();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const next = params.get('next');
  const destination = next?.startsWith('/') && !next.startsWith('//') ? next : '/';
  if (user) return <Navigate to={destination} replace />;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      await login(String(data.get('username')), String(data.get('password')));
      navigate(destination, { replace: true });
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page">
      <div className="login-identity">
        <BrandLockup />
        <span className="login-brand-name">PERPI DRS</span>
      </div>
      <div className="login-card">
        <h1>Document Routing System</h1>
        {error && <Notice error>{error}</Notice>}
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="username">Username</label>
            <input id="username" name="username" autoComplete="username" required autoFocus />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </div>
          <button className="button button-primary login-submit" disabled={busy}>
            <ArrowRightEndOnRectangleIcon width={18} height={18} aria-hidden="true" />
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </main>
  );
}
