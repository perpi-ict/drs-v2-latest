import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ChatBubbleLeftIcon,
  XMarkIcon,
  PrinterIcon,
  PencilSquareIcon,
  TrashIcon,
  ArrowTopRightOnSquareIcon,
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
import { DocumentHistory } from './history';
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
    [dialog, setDialog] = useState<'status' | 'reply' | null>(null),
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
  const documentPath = '/documents/' + encodeURIComponent(routing);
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
  function openDialog(value: 'status' | 'reply') {
    setError('');
    if (value === 'status') setAction('Received');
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
      await api(documentPath + path, {
        method,
        body: body instanceof FormData ? body : JSON.stringify(body),
      });
      setData(await api<DocumentDetail>(documentPath));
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
  async function reply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const comments = String(form.get('comments') || '').trim();
    const file = form.get('file');
    const hasFile = file instanceof File && Boolean(file.name);
    if (!comments && !hasFile) {
      setError('Write a message or attach a file.');
      return;
    }
    if (hasFile && (!file.size || file.size > maxUploadBytes)) {
      setError('Select a PDF, PNG, or JPG of 15 MB or less.');
      return;
    }
    if (!hasFile) form.delete('file');
    form.set('comments', comments);
    form.set('revision', String(doc!.revision));
    if (await mutation('/replies', form, 'Reply posted to Document history.')) {
      setDialog(null);
      selectStep(2);
    }
  }
  async function edit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const saved = await mutation(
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
    if (saved) setEditing(false);
  }
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const file = form.get('file');
    if (!(file instanceof File) || !file.size || file.size > maxUploadBytes) {
      setError('Select a valid PDF of 15 MB or less.');
      return;
    }
    form.set('revision', String(doc!.revision));
    if (await mutation('/files', form, 'Main PDF uploaded.')) element.reset();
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
  const latestFile = data.files[0];
  const responseHint =
    doc.tags === 'For Signature'
      ? 'Open the document first. After signing, reply with the signed copy or confirm that you signed it in DRS.'
      : doc.tags === 'For Review'
        ? 'Review the document, then reply with your comments or an annotated copy.'
        : 'Review the document, then reply to acknowledge receipt or share what happens next.';
  return (
    <>
      <PageHeading title="Document Details" subtitle={routing}>
        <div className="heading-actions">
          <Link className="button button-outline" to={documentPath + '/print'} target="_blank">
            <PrinterIcon width={17} height={17} aria-hidden="true" />
            Print slip
          </Link>
          <button
            className="button button-outline"
            disabled={busy}
            onClick={() => {
              setError('');
              setEditing(true);
            }}
          >
            <PencilSquareIcon width={17} height={17} aria-hidden="true" />
            Edit
          </button>
          {user?.role === 'superadmin' && (
            <button className="button button-danger-outline" onClick={() => setDeleting(true)}>
              <TrashIcon width={17} height={17} aria-hidden="true" />
              Delete
            </button>
          )}
          <Link to={closeTo} className="button button-outline">
            <XMarkIcon width={17} height={17} aria-hidden="true" /> Close
          </Link>
        </div>
      </PageHeading>
      <section className="document-quick-actions" aria-label="Document actions">
        {data.needsResponse && (
          <div className="document-next-step">
            <h2>Next step</h2>
            <p>{responseHint}</p>
          </div>
        )}
        <div className="document-action-buttons">
          {data.needsResponse && (
            <button className="button button-outline" type="button" onClick={() => selectStep(3)}>
              <DocumentTextIcon width={17} height={17} aria-hidden="true" /> Open files
            </button>
          )}
          <button
            className={'button ' + (data.needsResponse ? 'button-primary' : 'button-outline')}
            type="button"
            disabled={busy}
            onClick={() => openDialog('reply')}
          >
            <ChatBubbleLeftIcon width={17} height={17} aria-hidden="true" /> Reply
          </button>
          <button
            className="button button-outline"
            type="button"
            disabled={busy}
            onClick={() => openDialog('status')}
          >
            <ClipboardDocumentCheckIcon width={17} height={17} aria-hidden="true" /> Update status
          </button>
        </div>
      </section>
      {error && !dialog && !editing && <Notice error>{error}</Notice>}
      {message && <Notice>{message}</Notice>}
      <div className="document-review">
        <Steps labels={sections} current={step} onSelect={selectStep} numbered={false} />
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
        <DocumentHistory
          entries={data.history}
          documentPath={documentPath}
          hidden={step !== 2}
          isPrivate={doc.isPrivate}
          specificPerson={doc.specificPerson}
        />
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
                      Open document link
                    </a>
                  </dd>
                </div>
              </dl>
            )}
            <div className="file-section-intro">
              <h3>Main PDF</h3>
              <p>The primary document and its saved versions.</p>
            </div>
            <div className="file-list">
              {!latestFile && <p className="cell-secondary">No main PDF has been uploaded.</p>}
              {data.files.map((file, index) => (
                <div className="file-item" key={file.id}>
                  <DocumentTextIcon width={22} height={22} aria-hidden="true" />
                  <div>
                    <a href={'/api/v1' + documentPath + '/files/' + file.id}>
                      {file.originalFilename}
                    </a>
                    <span className="cell-secondary">
                      Version {file.versionNo} · {Math.ceil(file.byteSize / 1024)} KB
                      {file.id === latestFile?.id ? ' · Current' : ''}
                      {index === data.files.length - 1 ? ' · Original' : ''}
                      {file.kind === 'documenso_signed' ? ' · Signed via Documenso' : ''}
                      {file.isFrozen ? ' · Frozen' : ''}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="file-controls">
              {latestFile && !latestFile.isFrozen && (
                <div className="freeze-help">
                  <p>
                    Freeze the current version to use it for DRS signing or completion approval.
                  </p>
                  <button
                    className="button button-outline"
                    disabled={busy}
                    onClick={() =>
                      mutation(
                        '/freeze',
                        { revision: doc.revision },
                        'PDF frozen for signing and approval.',
                      )
                    }
                  >
                    <LockClosedIcon width={16} height={16} aria-hidden="true" />
                    Freeze PDF
                  </button>
                </div>
              )}
              <details className="main-pdf-upload">
                <summary>
                  {latestFile ? 'Upload a new main PDF version' : 'Upload a main PDF'}
                </summary>
                <form onSubmit={upload} className="form-stack">
                  {latestFile && (
                    <p className="cell-secondary">
                      A new version becomes current and supersedes previous approvals. Use Reply to
                      send a signed copy while keeping the current main PDF.
                    </p>
                  )}
                  <label className="field">
                    PDF file
                    <input type="file" name="file" accept="application/pdf,.pdf" required />
                    <span className="cell-secondary">15 MB maximum</span>
                  </label>
                  <button className="button button-outline" disabled={busy}>
                    <ArrowUpTrayIcon width={16} height={16} aria-hidden="true" />
                    {latestFile ? 'Upload new version' : 'Upload PDF'}
                  </button>
                </form>
              </details>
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
                  disabled={busy || !latestFile?.isFrozen}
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
              <>
                {latestFile && !latestFile.isFrozen && (
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={busy}
                    onClick={() => {
                      closeDialog();
                      selectStep(3);
                    }}
                  >
                    Go to Files to freeze the main PDF
                  </button>
                )}
                <label className="field">
                  Paper use
                  <select name="handling" defaultValue="" required>
                    <option value="">Select paper use</option>
                    <option value="paperless">Fully digital</option>
                    <option value="paper_used">Paper was used</option>
                    <option value="unknown">Not sure</option>
                  </select>
                </label>
              </>
            )}
            <label className="field">
              Comments
              <textarea aria-label="Comments" name="comments" rows={3} maxLength={16000} />
            </label>
            <button
              className="button button-primary"
              disabled={busy || (action === 'Completed' && latestFile && !latestFile.isFrozen)}
            >
              <CheckIcon width={17} height={17} aria-hidden="true" />
              Update status
            </button>
          </form>
        </Modal>
      )}
      {dialog === 'reply' && (
        <Modal title="Reply to document" onClose={closeDialog}>
          {error && <Notice error>{error}</Notice>}
          <form onSubmit={reply} className="form-stack" aria-busy={busy}>
            <p className="cell-secondary">
              Your reply appears in Document history for the sender and others with access.
            </p>
            <label className="field">
              Message
              <textarea name="comments" rows={4} maxLength={16000} autoFocus />
            </label>
            <label className="field">
              Attach a signed copy or other file (optional)
              <input type="file" name="file" accept=".pdf,.png,.jpg,.jpeg" />
              <span className="cell-secondary">
                PDF, PNG or JPG up to 15 MB. The file is saved with your reply.
              </span>
            </label>
            <button className="button button-primary" disabled={busy}>
              <CheckIcon width={17} height={17} aria-hidden="true" />
              {busy ? 'Sending…' : 'Send reply'}
            </button>
          </form>
        </Modal>
      )}
      {editing && (
        <Modal
          title="Edit Document"
          onClose={() => {
            if (!busy) {
              setError('');
              setEditing(false);
            }
          }}
        >
          {error && <Notice error>{error}</Notice>}
          <form onSubmit={edit} className="form-stack" aria-busy={busy}>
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
                disabled={busy}
                onClick={() => {
                  setError('');
                  setEditing(false);
                }}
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
