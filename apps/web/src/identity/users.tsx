import { useEffect, useState, type FormEvent } from 'react';
import { UserPlusIcon, PencilSquareIcon, MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import type { User, Lookups } from '@perpi/contracts';
import { Modal, MultiSelect, Notice } from '../../../../packages/ui/src';
import { api, shortOffice } from '../lib/api';
import { PageHeading } from '../components/page-heading';
import { LoadingStatus, Skeleton, SkeletonRows } from '../components/skeleton';
export function ManageUsers() {
  const [users, setUsers] = useState<User[]>([]),
    [lookups, setLookups] = useState<Lookups | null>(null),
    [editing, setEditing] = useState<User | true | null>(null),
    [allowedOffices, setAllowedOffices] = useState<string[]>([]),
    [allowedDocTypes, setAllowedDocTypes] = useState<string[]>([]),
    [error, setError] = useState(''),
    [modalError, setModalError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const load = () => api<User[]>('/users').then(setUsers);
  useEffect(() => {
    Promise.all([load(), api<Lookups>('/lookups').then(setLookups)])
      .catch((error) => setError(error.message))
      .finally(() => setLoading(false));
  }, []);
  function edit(user: User | true) {
    setEditing(user);
    setAllowedOffices(user === true ? [] : user.allowedOffices);
    setAllowedDocTypes(user === true ? [] : user.allowedDocTypes);
    setModalError('');
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget),
      body: any = Object.fromEntries(form.entries());
    body.allowedOffices = allowedOffices;
    body.allowedDocTypes = allowedDocTypes;
    if (!body.password) delete body.password;
    setBusy(true);
    setModalError('');
    try {
      await api('/users' + (editing && editing !== true ? '/' + editing.id : ''), {
        method: editing === true ? 'POST' : 'PATCH',
        body: JSON.stringify(body),
      });
      await load();
      setEditing(null);
      setMessage('User saved.');
    } catch (error) {
      setModalError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const existing = editing && editing !== true ? editing : null;
  const visibleUsers = users.filter((user) =>
    [user.fullName, user.username, user.office].some((value) =>
      value.toLowerCase().includes(search.toLowerCase()),
    ),
  );
  return (
    <>
      <PageHeading title="Manage Users">
        <button className="button button-primary" onClick={() => edit(true)} disabled={!lookups}>
          <UserPlusIcon width={18} height={18} aria-hidden="true" />
          Create User
        </button>
      </PageHeading>
      {error && <Notice error>{error}</Notice>}
      {message && <Notice>{message}</Notice>}
      {loading && <LoadingStatus>Loading users…</LoadingStatus>}
      <section className="panel">
        <div className="toolbar">
          <div className="search-box user-search">
            <MagnifyingGlassIcon width={18} height={18} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search users"
              placeholder="Search users"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {loading ? (
            <Skeleton className="skeleton-count" />
          ) : (
            <span className="count">{visibleUsers.length}</span>
          )}
        </div>
        <div className="table-scroll">
          <table aria-busy={loading}>
            <thead>
              <tr>
                <th>Full Name</th>
                <th>Username</th>
                <th>Office</th>
                <th>Role</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && <SkeletonRows columns={6} rows={6} />}
              {!loading &&
                visibleUsers.map((user) => (
                  <tr key={user.id}>
                    <td>{user.fullName}</td>
                    <td>{user.username}</td>
                    <td title={user.office}>{shortOffice(user.office)}</td>
                    <td>
                      {
                        {
                          superadmin: 'Superadmin',
                          document_controller: 'Document Controller',
                          user: 'User',
                        }[user.role]
                      }
                    </td>
                    <td>
                      <span
                        className={
                          'status-badge ' + (user.status === 'active' ? 'completed' : 'archived')
                        }
                      >
                        {user.status === 'active' ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td>
                      <button
                        className="button button-quiet"
                        onClick={() => edit(user)}
                        disabled={!lookups}
                      >
                        <PencilSquareIcon width={16} height={16} aria-hidden="true" />
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              {!loading && !error && visibleUsers.length === 0 && (
                <tr>
                  <td className="empty-state" colSpan={6}>
                    No users found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      {editing && (
        <Modal
          title={editing === true ? 'Create User' : 'Edit User'}
          onClose={() => setEditing(null)}
        >
          {modalError && <Notice error>{modalError}</Notice>}
          <form onSubmit={save} className="form-stack">
            <div className="form-grid compact-grid">
              <label className="field">
                Full Name
                <input name="fullName" defaultValue={existing?.fullName} required maxLength={100} />
              </label>
              <label className="field">
                Username
                <input
                  name="username"
                  defaultValue={existing?.username}
                  required
                  minLength={3}
                  maxLength={100}
                  pattern="[a-zA-Z0-9._-]+"
                  autoComplete="off"
                />
              </label>
              <label className="field">
                Password
                <input
                  name="password"
                  type="password"
                  minLength={12}
                  maxLength={72}
                  required={editing === true}
                  autoComplete="new-password"
                />
              </label>
              <label className="field">
                Email
                <input name="email" type="email" defaultValue={existing?.email || ''} />
              </label>
              <label className="field">
                Role
                <select name="role" defaultValue={existing?.role || 'user'}>
                  <option value="user">User</option>
                  <option value="document_controller">Document Controller</option>
                  <option value="superadmin">Superadmin</option>
                </select>
              </label>
              <label className="field">
                Office
                <select name="office" defaultValue={existing?.office || ''}>
                  <option value="">Select office</option>
                  {lookups?.offices.map((office) => (
                    <option key={office}>{office}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Status
                <select
                  aria-label="Status"
                  name="status"
                  defaultValue={existing?.status || 'active'}
                >
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                </select>
              </label>
              <MultiSelect
                label="Additional offices"
                options={lookups?.offices.map((office) => ({ value: office, label: office })) || []}
                value={allowedOffices}
                onChange={setAllowedOffices}
              />
              <MultiSelect
                label="Document types"
                options={lookups?.documentTypes.map((type) => ({ value: type, label: type })) || []}
                value={allowedDocTypes}
                onChange={setAllowedDocTypes}
              />
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="button button-outline"
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
              <button className="button button-primary" disabled={busy}>
                Save user
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
