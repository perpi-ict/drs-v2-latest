import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useLocation, Link } from 'react-router-dom';
import { Session, useSession } from './identity/session';
import { Login } from './identity/login';
import { Layout } from './layout';
import { DocumentListPage } from './documents/list';
import { SendDocument } from './documents/send';
import { DocumentDetails } from './documents/detail';
import { PrintSlip } from './documents/print';
import { VerifyDocument } from './documents/verify';
import { ReportsPage } from './reporting/reports';
import { MetricsPage } from './reporting/metrics';
import { MyActivity } from './reporting/my-activity';
import { ManageUsers } from './identity/users';
import { LoadingStatus, Skeleton } from './components/skeleton';
import { BrandLockup } from './components/brand-lockup';
import './styles.css';
import './brand.css';
function Protected({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { user, loading } = useSession(),
    location = useLocation();
  if (loading)
    return (
      <div className="app-shell">
        <LoadingStatus>Loading PERPI DRS…</LoadingStatus>
        <aside className="sidebar session-skeleton" aria-hidden="true">
          <div className="brand">
            <BrandLockup decorative />
            <span>PERPI DRS</span>
          </div>
          <div className="session-skeleton-nav">
            <Skeleton />
            <Skeleton />
            <Skeleton />
          </div>
        </aside>
        <main className="workspace session-skeleton-main" aria-busy="true">
          <div className="panel session-skeleton-heading">
            <Skeleton className="skeleton-short" />
          </div>
          <div className="panel">
            <div className="form-stack">
              <Skeleton />
              <Skeleton />
              <Skeleton />
              <Skeleton />
            </div>
          </div>
        </main>
      </div>
    );
  if (!user)
    return (
      <Navigate
        to={'/login?next=' + encodeURIComponent(location.pathname + location.search)}
        replace
      />
    );
  if (admin && user.role !== 'superadmin') return <Navigate to="/" replace />;
  return children;
}
function App() {
  return (
    <BrowserRouter>
      <Session>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/verify" element={<VerifyDocument />} />
          <Route
            path="/documents/:routing/print"
            element={
              <Protected>
                <PrintSlip />
              </Protected>
            }
          />
          <Route
            element={
              <Protected>
                <Layout />
              </Protected>
            }
          >
            <Route index element={<DocumentListPage />} />
            <Route path="send" element={<SendDocument />} />
            <Route path="archive" element={<DocumentListPage archive />} />
            <Route path="my-activity" element={<MyActivity />} />
            <Route path="documents/:routing" element={<DocumentDetails />} />
            <Route
              path="metrics"
              element={
                <Protected admin>
                  <MetricsPage />
                </Protected>
              }
            />
            <Route
              path="reports"
              element={
                <Protected admin>
                  <ReportsPage />
                </Protected>
              }
            />
            <Route
              path="users"
              element={
                <Protected admin>
                  <ManageUsers />
                </Protected>
              }
            />
            <Route
              path="*"
              element={
                <>
                  <h1>Page not found</h1>
                  <Link to="/">Dashboard</Link>
                </>
              }
            />
          </Route>
        </Routes>
      </Session>
    </BrowserRouter>
  );
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
