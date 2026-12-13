import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  PaperAirplaneIcon,
  DocumentTextIcon,
  ArrowsRightLeftIcon,
  PaperClipIcon,
} from '@heroicons/react/24/outline';
import type { DocumentInput, Lookups } from '@perpi/contracts';
import { MultiSelect, Notice } from '../../../../packages/ui/src';
import { api } from '../lib/api';
import { useSession } from '../identity/session';
import { PageHeading } from '../components/page-heading';
import { LoadingStatus, SkeletonFields } from '../components/skeleton';
import { Steps } from '../components/steps';
import { AttachmentPicker, maxUploadBytes, uploadAttachments } from './attachments';
const steps = ['Document details', 'Routing', 'Document'] as const;
const initial: DocumentInput = {
  fromOffice: '',
  docType: '',
  details: '',
  purpose: '',
  toOffice: '',
  ccOffices: [],
  attnUsers: [],
  tags: '',
  isPrivate: false,
  recipientType: '',
  specificPerson: '',
  privateOffice: '',
  docLink: '',
};
export function SendDocument() {
  const { user } = useSession(),
    navigate = useNavigate();
  const [lookups, setLookups] = useState<Lookups | null>(null),
    [form, setForm] = useState<DocumentInput>(initial),
    [file, setFile] = useState<File | null>(null),
    [attachments, setAttachments] = useState<File[]>([]),
    [created, setCreated] = useState(''),
    [uploadProgress, setUploadProgress] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [step, setStep] = useState(0),
    [key, setKey] = useState(() => crypto.randomUUID());
  useEffect(() => {
    api<Lookups>('/lookups')
      .then((value) => {
        setLookups(value);
        setForm((previous) => ({
          ...previous,
          fromOffice: user?.office || value.fromOffices[0] || '',
        }));
      })
      .catch((error) => setError(error.message));
  }, [user?.office]);
  function update<K extends keyof DocumentInput>(name: K, value: DocumentInput[K]) {
    setForm((previous) => ({ ...previous, [name]: value }));
    setKey(crypto.randomUUID());
  }
  function goToStep(index: number) {
    if (index === step) return;
    setError('');
    setStep(index);
    requestAnimationFrame(() => document.getElementById('send-step-' + index)?.focus());
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step < steps.length - 1) {
      goToStep(step + 1);
      return;
    }
    if (file && (!file.size || file.size > maxUploadBytes)) {
      setError('Select a valid PDF of 15 MB or less.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const routingNumber =
        created ||
        (
          await api<{ routingNumber: string }>('/documents', {
            method: 'POST',
            headers: { 'Idempotency-Key': key },
            body: JSON.stringify({
              ...form,
              toOffice: form.isPrivate ? form.privateOffice : form.toOffice,
            }),
          })
        ).routingNumber;
      setCreated(routingNumber);
      if (file) {
        setUploadProgress('Uploading main PDF…');
        const data = new FormData();
        data.set('file', file);
        data.set('revision', '0');
        await api('/documents/' + routingNumber + '/files', { method: 'POST', body: data });
        setFile(null);
      }
      await uploadAttachments(routingNumber, attachments, setUploadProgress, (_, remaining) =>
        setAttachments(remaining),
      );
      navigate('/documents/' + routingNumber, {
        state: { message: 'Document sent successfully.' },
      });
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setUploadProgress('');
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading title="Send Document" />
      {error && <Notice error>{error}</Notice>}
      {created && <Notice>Document sent. {created}</Notice>}
      {!lookups && !error && (
        <>
          <LoadingStatus>Loading document form…</LoadingStatus>
          <div className="document-form" aria-busy="true">
            {[
              { title: 'Document details', Icon: DocumentTextIcon, count: 4 },
              { title: 'Routing', Icon: ArrowsRightLeftIcon, count: 4 },
              { title: 'Document', Icon: PaperClipIcon, count: 2 },
            ].map(({ title, Icon, count }) => (
              <section className="panel" key={title}>
                <div className="panel-heading">
                  <Icon width={18} height={18} aria-hidden="true" />
                  <h2>{title}</h2>
                </div>
                <SkeletonFields count={count} />
              </section>
            ))}
          </div>
        </>
      )}
      {lookups && (
        <form onSubmit={submit} className="document-form" aria-busy={busy}>
          <Steps
            labels={steps}
            current={step}
            blocked={(index) => busy || !!created || index > step}
            onSelect={goToStep}
          />
          <section className="panel" hidden={step !== 0}>
            <div className="panel-heading">
              <DocumentTextIcon width={18} height={18} aria-hidden="true" />
              <h2 id="send-step-0" tabIndex={-1}>
                Document details
              </h2>
            </div>
            <fieldset className="form-grid step-fields" disabled={busy || step !== 0}>
              <label className="field">
                From office{' '}
                <select
                  aria-label="From office"
                  required
                  value={form.fromOffice}
                  onChange={(event) => update('fromOffice', event.target.value)}
                >
                  <option value="">Select office</option>
                  {lookups?.fromOffices.map((office) => (
                    <option key={office}>{office}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Initiated by
                <input value={user?.fullName || ''} readOnly />
              </label>
              <label className="field field-wide">
                Document type
                <select
                  aria-label="Document type"
                  required
                  value={form.docType}
                  onChange={(event) => update('docType', event.target.value)}
                >
                  <option value="">Select document type</option>
                  {lookups?.documentTypes.map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </select>
              </label>
              <label className="field field-wide">
                Details
                <textarea
                  rows={3}
                  maxLength={16000}
                  value={form.details}
                  onChange={(event) => update('details', event.target.value)}
                />
              </label>
              <label className="field field-wide">
                Purpose
                <textarea
                  rows={2}
                  maxLength={16000}
                  value={form.purpose}
                  onChange={(event) => update('purpose', event.target.value)}
                />
              </label>
            </fieldset>
          </section>
          <section className="panel" hidden={step !== 1}>
            <div className="panel-heading">
              <ArrowsRightLeftIcon width={18} height={18} aria-hidden="true" />
              <h2 id="send-step-1" tabIndex={-1}>
                Routing
              </h2>
            </div>
            <fieldset className="form-grid step-fields" disabled={busy || step !== 1}>
              <label className="check-option field-wide privacy-toggle">
                <input
                  type="checkbox"
                  aria-describedby="private-routing-help"
                  checked={form.isPrivate}
                  onChange={(event) => {
                    update('isPrivate', event.target.checked);
                    update('specificPerson', '');
                  }}
                />
                <span>Private routing</span>
              </label>
              <p id="private-routing-help" className="field-wide cell-secondary">
                Limit access to the selected person or office, you, and DRS administrators and
                document controllers.
              </p>
              {form.isPrivate ? (
                <>
                  <label className="field">
                    Private recipient
                    <select
                      aria-label="Private recipient"
                      required
                      value={form.recipientType}
                      onChange={(event) => update('recipientType', event.target.value)}
                    >
                      <option value="">Select private recipient</option>
                      <option value="office">Send to Office/Division</option>
                      <option value="person">Send to Specific Person</option>
                    </select>
                  </label>
                  <label className="field">
                    Office
                    <select
                      aria-label="Office"
                      required
                      value={form.privateOffice}
                      onChange={(event) => {
                        update('privateOffice', event.target.value);
                        update('specificPerson', '');
                      }}
                    >
                      <option value="">Select office</option>
                      {lookups?.offices.map((office) => (
                        <option key={office}>{office}</option>
                      ))}
                    </select>
                  </label>
                  {form.recipientType === 'person' && (
                    <label className="field field-wide">
                      Person
                      <select
                        aria-label="Person"
                        required
                        value={form.specificPerson}
                        onChange={(event) => update('specificPerson', event.target.value)}
                      >
                        <option value="">Select person</option>
                        {lookups?.people
                          .filter((person) => person.office === form.privateOffice)
                          .map((person) => (
                            <option key={person.fullName}>{person.fullName}</option>
                          ))}
                      </select>
                    </label>
                  )}
                </>
              ) : (
                <>
                  <label className="field field-wide">
                    To office
                    <select
                      aria-label="To office"
                      aria-describedby="office-routing-help"
                      required
                      value={form.toOffice}
                      onChange={(event) => update('toOffice', event.target.value)}
                    >
                      <option value="">Select receiving office</option>
                      {lookups?.offices.map((office) => (
                        <option key={office}>{office}</option>
                      ))}
                    </select>
                    <span id="office-routing-help" className="cell-secondary">
                      Active DRS users in this office see the document on their dashboard. ATTN adds
                      named recipients. Delivery stays in DRS.
                    </span>
                  </label>
                  <MultiSelect
                    label="CC"
                    options={
                      lookups?.offices.map((office) => ({ value: office, label: office })) || []
                    }
                    value={form.ccOffices}
                    onChange={(value) => update('ccOffices', value)}
                  />
                  <MultiSelect
                    label="ATTN"
                    options={
                      lookups?.people.map((person) => ({
                        value: person.fullName,
                        label: person.fullName,
                      })) || []
                    }
                    value={form.attnUsers}
                    onChange={(value) => update('attnUsers', value)}
                  />
                </>
              )}
              <label className="field field-wide">
                Action required
                <select
                  aria-label="Action required"
                  value={form.tags}
                  onChange={(event) => update('tags', event.target.value)}
                >
                  <option value="">None</option>
                  {['For Signature', 'For Review', 'FYI'].map((tag) => (
                    <option key={tag}>{tag}</option>
                  ))}
                </select>
              </label>
            </fieldset>
          </section>
          <section className="panel" hidden={step !== 2}>
            <div className="panel-heading">
              <PaperClipIcon width={18} height={18} aria-hidden="true" />
              <h2 id="send-step-2" tabIndex={-1}>
                Document
              </h2>
            </div>
            <fieldset className="form-grid step-fields" disabled={busy || step !== 2}>
              <label className="field field-wide">
                Document link
                <input
                  type="url"
                  disabled={!!created}
                  value={form.docLink}
                  maxLength={4000}
                  onChange={(event) => update('docLink', event.target.value)}
                />
              </label>
              {(!created || file) && (
                <label className="field field-wide">
                  Main PDF
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(event) => setFile(event.target.files?.[0] || null)}
                  />
                  <span className="cell-secondary">
                    The primary document for review, version tracking, and DRS signing. PDF up to 15
                    MB.
                  </span>
                </label>
              )}
              <p className="field-wide cell-secondary">
                Use attachments for supporting files such as reference PDFs, scans, or images.
              </p>
              <AttachmentPicker
                files={attachments}
                onChange={setAttachments}
                onError={setError}
                disabled={busy}
              />
            </fieldset>
          </section>
          <div className="form-actions step-actions">
            {created ? (
              <Link
                to={'/documents/' + created + '?section=files'}
                className="button button-outline"
              >
                Open document
              </Link>
            ) : step > 0 ? (
              <button
                className="button button-outline"
                type="button"
                onClick={() => goToStep(step - 1)}
                disabled={busy}
              >
                Back
              </button>
            ) : (
              <Link to="/" className="button button-outline">
                Cancel
              </Link>
            )}
            <button className="button button-primary" disabled={busy}>
              {step < steps.length - 1 ? (
                'Next'
              ) : (
                <>
                  <PaperAirplaneIcon width={18} height={18} aria-hidden="true" />
                  {busy
                    ? uploadProgress || 'Sending…'
                    : created
                      ? 'Retry uploads'
                      : 'Send Document'}
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </>
  );
}
