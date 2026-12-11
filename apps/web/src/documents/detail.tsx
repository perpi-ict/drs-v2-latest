import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ChatBubbleLeftIcon,
  XMarkIcon,
  PrinterIcon,
  PencilSquareIcon,
  TrashIcon,
  ArrowTopRightOnSquareIcon,
  ClockIcon,
  ClipboardDocumentCheckIcon,
  CheckBadgeIcon,
  ArrowUpTrayIcon,
  LockClosedIcon,
  DocumentTextIcon,
  CheckIcon,
} from '@heroicons/react/24/outline';
import type { DocumentDetail, Lookups } from '@perpi/contracts';
import { Modal, Notice } from '../../../../packages/ui/src';
import { api, dateTime, safeLink, statusClass } from '../lib/api';
import { useSession } from '../identity/session';
import { PageHeading } from '../components/page-heading';
import { LoadingStatus, SkeletonFields } from '../components/skeleton';
import { Steps } from '../components/steps';
import { AttachmentsPanel, maxUploadBytes } from './attachments';
const sections = ['Document information', 'Routing', 'Document history', 'Files'] as const;
export function DocumentDetails() {
  const { routing = '' } = useParams();
  return <DocumentDetailsContent key={routing} routing={routing} />;
}
function DocumentDetailsContent({ routing }: { routing: string }) {
  const location = useLocation(),
    navigate = useNavigate(),
    { user } = useSession();
  const [data, setData] = useState<DocumentDetail | null>(null),
    [lookups, setLookups] = useState<Lookups | null>(null),
    [loadError, setLoadError] = useState(''),
    [error, setError] = useState(location.state?.error || ''),
    [message, setMessage] = useState(location.state?.message || ''),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState(false),
    [deleting, setDeleting] = useState(false),
    [step, setStep] = useState(() => {
      const section = new URLSearchParams(location.search).get('section');
      return section === 'history' ? 2 : section === 'files' ? 3 : 0;
    }),
    [dialog, setDialog] = useState<'status' | 'feedback' | null>(null),
    [action, setAction] = useState('Received'),
    [signingUrl, setSigningUrl] = useState('');
  useEffect(() => {
    let current = true;
    Promise.all([
      api<DocumentDetail>('/documents/' + encodeURIComponent(routing)),
      api<Lookups>('/lookups'),
    ])
      .then(([detail, values]) => {
        if (current) {
          setData(detail);
          setLookups(values);
          if (detail.unreadDelivery) {
            void api('/documents/' + encodeURIComponent(routing) + '/read', {
              method: 'POST',
              body: JSON.stringify({ delivery: detail.unreadDelivery }),
            }).catch(() => {
              // The server keeps the label if the read receipt cannot be saved.
            });
          }
        }
      })
      .catch((error) => {
        if (current) setLoadError(error.message);
      });
    return () => {
      current = false;
    };
  }, [routing]);
  const doc = data?.document;
  const returnTo = location.state?.returnTo;
  const closeTo =
    typeof returnTo === 'string' && /^\/(?:archive|reports|my-activity)?(?:\?.*)?$/.test(returnTo)
      ? returnTo
      : doc && ['Completed', 'Archived'].includes(doc.status)
        ? '/archive'
        : '/';
  function selectStep(index: number) {
    setStep(index);
    requestAnimationFrame(() => document.getElementById('document-section-' + index)?.focus());
  }
  function openDialog(value: 'status' | 'feedback') {
    setError('');
    setDialog(value);
  }
  function closeDialog() {
    if (busy) return;
    setError('');
    setDialog(null);
  }
  async function mutation(path: string, body: unknown, success: string, method = 'POST') {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await api('/documents/' + encodeURIComponent(routing) + path, {
        method,
        body: JSON.stringify(body),
      });
      setData(await api<DocumentDetail>('/documents/' + encodeURIComponent(routing)));
      setMessage(success);
      return true;
    } catch (error) {
      setError((error as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function updateStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const ok = await mutation(
      '/actions',
      {
        revision: doc!.revision,
        status: action,
        office: String(form.get('office') || ''),
        actingOffice: String(form.get('actingOffice') || ''),
        comments: String(form.get('comments') || ''),
        handling: action === 'Completed' ? String(form.get('handling')) : undefined,
      },
      'Status updated.',
    );
    if (ok) setDialog(null);
  }
  async function addFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const comments = String(new FormData(event.currentTarget).get('comments') || '').trim();
    if (!comments) {
      setError('Enter feedback before saving.');
      return;
    }
    if (await mutation('/feedback', { revision: doc!.revision, comments }, 'Feedback saved.')) {
      setDialog(null);
      selectStep(2);
    }
  }
  async function edit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setEditing(false);
    await mutation(
      '',
      {
        revision: doc!.revision,
        docType: String(form.get('docType')),
        details: String(form.get('details')),
        purpose: String(form.get('purpose')),
        tags: String(form.get('tags')),
      },
      'Document updated.',
      'PATCH',
    );
  }
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get('file');
    if (!(file instanceof File) || !file.size || file.size > maxUploadBytes) {
      setError('Select a valid PDF of 15 MB or less.');
      return;
    }
    form.set('revision', String(doc!.revision));
    setBusy(true);
    setError('');
    try {
      await api('/documents/' + encodeURIComponent(routing) + '/files', {
        method: 'POST',
        body: form,
      });
      setData(await api<DocumentDetail>('/documents/' + encodeURIComponent(routing)));
      setMessage('PDF uploaded.');
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setDeleting(false);
    setBusy(true);
    try {
      await api('/documents/' + encodeURIComponent(routing), {
        method: 'DELETE',
        body: JSON.stringify({ revision: doc!.revision }),
      });
      navigate('/');
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!doc)
    return (
      <>
        <PageHeading title="Document Details" subtitle={routing}>
          <Link to={closeTo} className="button button-outline">
            Close
          </Link>
        </PageHeading>
        {loadError ? (
          <>
            <Notice error>{loadError}</Notice>
          </>
        ) : (
          <>
            <LoadingStatus>Loading document details…</LoadingStatus>
            <section className="panel document-review" aria-busy="true">
              <SkeletonFields count={4} />
            </section>
          </>
        )}
      </>
    );
  return (
    <>
      <PageHeading title="Document Details" subtitle={routing}>
        <div className="heading-actions">
          <Link
            className="button button-outline"
            to={'/documents/' + encodeURIComponent(routing) + '/print'}
            target="_blank"
          >
            <PrinterIcon width={17} height={17} aria-hidden="true" />
            Print slip
          </Link>
          <button className="button button-outline" onClick={() => setEditing(true)}>
            <PencilSquareIcon width={17} height={17} aria-hidden="true" />
            Edit
          </button>
          {user?.role === 'superadmin' && (
            <button className="button button-danger-outline" onClick={() => setDeleting(true)}>
              <TrashIcon width={17} height={17} aria-hidden="true" />
              Delete
            </button>
          )}
        </div>
      </PageHeading>
      <div className="document-quick-actions" role="group" aria-label="Document actions">
        <Link to={closeTo} className="button button-outline">
          <XMarkIcon width={17} height={17} aria-hidden="true" /> Close
        </Link>
        <button
          className="button button-outline"
          type="button"
          disabled={busy}
          onClick={() => openDialog('feedback')}
        >
          <ChatBubbleLeftIcon width={17} height={17} aria-hidden="true" /> Add feedback
        </button>
        <button
          className="button button-primary"
          type="button"
          disabled={busy}
          onClick={() => openDialog('status')}
        >
          <ClipboardDocumentCheckIcon width={17} height={17} aria-hidden="true" /> Update status
        </button>
      </div>
      {error && !dialog && <Notice error>{error}</Notice>}
      {message && <Notice>{message}</Notice>}
      <div className="document-review">
        <Steps labels={sections} current={step} onSelect={selectStep} />
        <section className="panel" hidden={step !== 0}>
          <div className="panel-heading">
            <DocumentTextIcon width={18} height={18} aria-hidden="true" />
            <h2 id="document-section-0" tabIndex={-1}>
              Document information
            </h2>
            {doc.isPrivate && (
              <span className="privacy-label">
                <LockClosedIcon width={15} height={15} aria-hidden="true" />
                Private
              </span>
            )}
          </div>
          <dl className="information-grid">
            <div>
              <dt>Document type</dt>
              <dd>{doc.docType}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                <span className={'status-badge ' + statusClass(doc.status)}>{doc.statusLabel}</span>
              </dd>
            </div>
            <div className="field-wide">
              <dt>Details</dt>
              <dd className="preserve-lines">{doc.details || '—'}</dd>
            </div>
            <div className="field-wide">
              <dt>Purpose</dt>
              <dd className="preserve-lines">{doc.purpose || '—'}</dd>
            </div>
            {doc.tags && (
              <div>
                <dt>Action required</dt>
                <dd>{doc.tags}</dd>
              </div>
            )}
            <div>
              <dt>Created</dt>
              <dd>{dateTime(doc.createdAt)}</dd>
            </div>
            <div>
              <dt>Last updated</dt>
              <dd>{dateTime(doc.updatedAt)}</dd>
            </div>
          </dl>
        </section>
        <section className="panel" hidden={step !== 1}>
          <div className="panel-heading">
            <h2 id="document-section-1" tabIndex={-1}>
              Routing
            </h2>
          </div>
          <dl className="information-grid">
            <div>
              <dt>From office</dt>
              <dd>{doc.fromOffice}</dd>
            </div>
            <div>
              <dt>To office</dt>
              <dd>{doc.toOffice || '—'}</dd>
            </div>
            <div>
              <dt>Initiated by</dt>
              <dd>{doc.initiatedBy}</dd>
            </div>
            <div>
              <dt>Days pending</dt>
              <dd>{doc.daysPending}</dd>
            </div>
            {doc.ccOffices.length > 0 && (
              <div className="field-wide">
                <dt>CC</dt>
                <dd>{doc.ccOffices.join(', ')}</dd>
              </div>
            )}
            {doc.attnUsers.length > 0 && (
              <div className="field-wide">
                <dt>ATTN</dt>
                <dd>{doc.attnUsers.join(', ')}</dd>
              </div>
            )}
            {doc.specificPerson && (
              <div className="field-wide">
                <dt>Person</dt>
                <dd>{doc.specificPerson}</dd>
              </div>
            )}
          </dl>
        </section>
        <section className="panel" hidden={step !== 2}>
          <div className="panel-heading">
            <ClockIcon width={18} height={18} aria-hidden="true" />
            <h2 id="document-section-2" tabIndex={-1}>
              Document history
            </h2>
            <span className="count">{data.history.length}</span>
          </div>
          <ol className="timeline">
            {data.history.map((item) => (
              <li key={item.id}>
                <span className="timeline-mark" aria-hidden="true" />
                <div>
                  <div className="timeline-top">
                    <strong>{item.changeType === 'Feedback' ? 'Feedback' : item.status}</strong>
                    <time dateTime={item.changeDate}>{dateTime(item.changeDate)}</time>
                  </div>
                  <span className="history-person">
                    {item.initiatedBy}
                    {item.fromOffice ? ' · ' + item.fromOffice : ''}
                  </span>
                  {item.handling && (
                    <p className="cell-secondary">
                      {item.handling === 'paperless'
                        ? 'Paperless'
                        : item.handling === 'paper_used'
                          ? 'Paper used'
                          : 'Paper use unknown'}
                    </p>
                  )}
                  {item.details && <p className="preserve-lines">{item.details}</p>}
                </div>
              </li>
            ))}
          </ol>
        </section>
        <div hidden={step !== 3}>
          <section className="panel">
            <div className="panel-heading">
              <DocumentTextIcon width={18} height={18} aria-hidden="true" />
              <h2 id="document-section-3" tabIndex={-1}>
                Files
              </h2>
            </div>
            {safeLink(doc.docLink) && (
              <dl className="information-grid">
                <div className="field-wide">
                  <dt>Document link</dt>
                  <dd>
                    <a
                      className="button button-outline"
                      href={safeLink(doc.docLink)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ArrowTopRightOnSquareIcon width={16} height={16} aria-hidden="true" />
                      View document
                    </a>
                  </dd>
                </div>
              </dl>
            )}
            <div className="file-list">
              {data.files.map((file) => (
                <div className="file-item" key={file.id}>
                  <DocumentTextIcon width={22} height={22} aria-hidden="true" />
                  <div>
                    <a
                      href={
                        '/api/v1/documents/' + encodeURIComponent(routing) + '/files/' + file.id
                      }
                    >
                      {file.originalFilename}
                    </a>
                    <span className="cell-secondary">
                      Version {file.versionNo} · {Math.ceil(file.byteSize / 1024)} KB
                      {file.isFrozen ? ' · Frozen' : ''}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="file-controls">
              {data.files.length > 0 && !data.files[0].isFrozen && (
                <button
                  className="button button-outline"
                  disabled={busy}
                  onClick={() => mutation('/freeze', { revision: doc.revision }, 'PDF frozen.')}
                >
                  <LockClosedIcon width={16} height={16} aria-hidden="true" />
                  Freeze PDF
                </button>
              )}
              <form onSubmit={upload} className="form-stack">
                <label className="field">
                  Main PDF
                  <input type="file" name="file" accept="application/pdf,.pdf" required />
                  <span className="cell-secondary">15 MB maximum</span>
                </label>
                <button className="button button-outline" disabled={busy}>
                  <ArrowUpTrayIcon width={16} height={16} aria-hidden="true" />
                  Upload PDF
                </button>
              </form>
            </div>
          </section>
          <AttachmentsPanel routing={routing} active={step === 3} />
          {data.approvals.length > 0 && (
            <section className="panel">
              <div className="panel-heading">
                <CheckBadgeIcon width={18} height={18} aria-hidden="true" />
                <h2>Approvals</h2>
              </div>
              <ul className="approval-list">
                {data.approvals.map((approval) => (
                  <li key={approval.id}>
                    <strong>{approval.signerFullName}</strong>
                    <span>
                      {approval.status} · {dateTime(approval.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.signingAvailable && (
            <section className="panel">
              <div className="panel-heading">
                <h2>Documenso</h2>
              </div>
              <div className="form-stack">
                <button
                  className="button button-outline"
                  disabled={busy || !data.files[0]?.isFrozen}
                  onClick={async () => {
                    setError('');
                    try {
                      const value = await api<{ url: string }>(
                        '/documents/' + encodeURIComponent(routing) + '/signing',
                        { method: 'POST', body: JSON.stringify({ revision: doc.revision }) },
                      );
                      setSigningUrl(value.url);
                    } catch (error) {
                      setError((error as Error).message);
                    }
                  }}
                >
                  Sign document
                </button>
                <button
                  className="button button-outline"
                  onClick={() => mutation('/signing/sync', {}, 'Signing status updated.')}
                >
                  Refresh signing status
                </button>
                {signingUrl && (
                  <a
                    className="button button-primary"
                    href={signingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open signing
                  </a>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
      <div className="form-actions step-actions document-review">
        {step > 0 && (
          <button
            type="button"
            className="button button-outline"
            onClick={() => selectStep(step - 1)}
          >
            Back
          </button>
        )}
        {step < sections.length - 1 && (
          <button
            type="button"
            className="button button-primary"
            onClick={() => selectStep(step + 1)}
          >
            Next
          </button>
        )}
      </div>
      {dialog === 'status' && (
        <Modal title="Update status" onClose={closeDialog}>
          {error && <Notice error>{error}</Notice>}
          <form className="form-stack" onSubmit={updateStatus}>
            <label className="field">
              Acting office
              <select
                aria-label="Acting office"
                name="actingOffice"
                required
                defaultValue={user?.office || lookups?.fromOffices[0] || ''}
              >
                {lookups?.fromOffices.map((office) => (
                  <option key={office}>{office}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Status
              <select
                aria-label="Status"
                name="status"
                value={action}
                onChange={(event) => setAction(event.target.value)}
              >
                {[
                  'Pending',
                  'Received',
                  'In Progress',
                  'Forward to',
                  'Return to Sender',
                  'Completed',
                  'Archived',
                ].map((status) => (
                  <option key={status}>{status}</option>
                ))}
              </select>
            </label>
            {['Forward to', 'Return to Sender'].includes(action) && (
              <label className="field">
                {action === 'Forward to' ? 'Forward to' : 'Return to Sender'}
                <select aria-label="Forward to" name="office" required>
                  <option value="">Select office</option>
                  {lookups?.offices.map((office) => (
                    <option key={office}>{office}</option>
                  ))}
                </select>
              </label>
            )}
            {action === 'Completed' && (
              <label className="field">
                Paper use
                <select name="handling" defaultValue="" required>
                  <option value="">Select paper use</option>
                  <option value="paperless">Fully digital</option>
                  <option value="paper_used">Paper was used</option>
                  <option value="unknown">Not sure</option>
                </select>
              </label>
            )}
            <label className="field">
              Comments
              <textarea aria-label="Comments" name="comments" rows={3} maxLength={16000} />
            </label>
            <button className="button button-primary" disabled={busy}>
              <CheckIcon width={17} height={17} aria-hidden="true" />
              Update status
            </button>
          </form>
        </Modal>
      )}
      {dialog === 'feedback' && (
        <Modal title="Add feedback" onClose={closeDialog}>
          {error && <Notice error>{error}</Notice>}
          <form onSubmit={addFeedback} className="form-stack" aria-busy={busy}>
            <label className="field">
              Feedback
              <textarea name="comments" rows={4} required maxLength={16000} autoFocus />
            </label>
            <button className="button button-primary" disabled={busy}>
              <CheckIcon width={17} height={17} aria-hidden="true" />
              Save feedback
            </button>
          </form>
        </Modal>
      )}
      {editing && (
        <Modal title="Edit Document" onClose={() => setEditing(false)}>
          <form onSubmit={edit} className="form-stack">
            <label className="field">
              Document type
              <select aria-label="Document type" name="docType" defaultValue={doc.docType}>
                {lookups?.documentTypes.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Details
              <textarea
                aria-label="Details"
                name="details"
                rows={4}
                defaultValue={doc.details || ''}
                maxLength={16000}
              />
            </label>
            <label className="field">
              Purpose
              <textarea
                aria-label="Purpose"
                name="purpose"
                rows={3}
                defaultValue={doc.purpose || ''}
                maxLength={16000}
              />
            </label>
            <label className="field">
              Action required
              <select aria-label="Action required" name="tags" defaultValue={doc.tags || ''}>
                <option value="">None</option>
                {['For Signature', 'For Review', 'FYI'].map((tag) => (
                  <option key={tag}>{tag}</option>
                ))}
              </select>
            </label>
            <div className="form-actions">
              <button
                type="button"
                className="button button-outline"
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
              <button className="button button-primary" disabled={busy}>
                Save changes
              </button>
            </div>
          </form>
        </Modal>
      )}
      {deleting && (
        <Modal title="Delete document?" onClose={() => setDeleting(false)}>
          <div className="delete-routing">{routing}</div>
          <div className="form-actions">
            <button className="button button-outline" onClick={() => setDeleting(false)}>
              Cancel
            </button>
            <button className="button button-danger" onClick={remove}>
              Delete
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
