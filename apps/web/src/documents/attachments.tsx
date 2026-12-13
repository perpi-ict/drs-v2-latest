import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDownTrayIcon, PaperClipIcon } from '@heroicons/react/24/outline';
import type { Attachment } from '@perpi/contracts';
import { Notice } from '../../../../packages/ui/src';
import { api } from '../lib/api';
import { LoadingStatus, Skeleton } from '../components/skeleton';

export const maxUploadBytes = 15_000_000;
const maxBatch = 10;
const endpoint = (routing: string) => '/documents/' + encodeURIComponent(routing) + '/attachments';
const fileSize = (bytes: number) =>
  bytes >= 1_000_000
    ? (bytes / 1_000_000).toFixed(1) + ' MB'
    : Math.max(1, Math.ceil(bytes / 1000)) + ' KB';

export function AttachmentPicker({
  files,
  onChange,
  onError,
  disabled,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  onError: (error: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="field field-wide">
      <label className="field">
        Attachments
        <input
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg"
          disabled={disabled}
          onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            if (selected.length > maxBatch) {
              onError('Select up to 10 attachments at a time.');
              return;
            }
            const invalid = selected.find(
              (file) =>
                !file.size || file.size > maxUploadBytes || !/\.(pdf|png|jpe?g)$/i.test(file.name),
            );
            if (invalid) {
              onError(invalid.name + ': select a PDF, PNG, or JPG of 15 MB or less.');
              return;
            }
            onError('');
            onChange(selected);
          }}
        />
      </label>
      <span className="cell-secondary">PDF, PNG, JPG · 15 MB per file · Up to 10 at a time</span>
      {files.length > 0 && (
        <ul className="attachment-queue" aria-label="Selected attachments">
          {files.map((file, index) => (
            <li key={file.name + ':' + index}>
              <span>
                {file.name} · {fileSize(file.size)}
              </span>
              <button
                className="button button-quiet"
                type="button"
                disabled={disabled}
                aria-label={'Remove ' + file.name}
                onClick={() => onChange(files.filter((_, position) => position !== index))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export async function uploadAttachments(
  routing: string,
  files: File[],
  onProgress: (progress: string) => void,
  onUploaded: (file: Attachment, remaining: File[]) => void,
) {
  for (const [index, file] of files.entries()) {
    onProgress(`Uploading ${index + 1} of ${files.length}`);
    const body = new FormData();
    body.set('file', file);
    try {
      const result = await api<Attachment>(endpoint(routing), { method: 'POST', body });
      onUploaded(result, files.slice(index + 1));
    } catch (error) {
      throw new Error(file.name + ': ' + (error as Error).message);
    }
  }
}

export function AttachmentsPanel({ routing, active }: { routing: string; active: boolean }) {
  const [attachments, setAttachments] = useState<Attachment[] | null>(null);
  const [selected, setSelected] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setError('');
    api<Attachment[]>(endpoint(routing), { signal: controller.signal })
      .then(setAttachments)
      .catch((failure) => {
        if (failure.name !== 'AbortError') setError(failure.message);
      });
    return () => controller.abort();
  }, [routing, active]);

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (busy || !selected.length) return;
    setBusy(true);
    setError('');
    try {
      await uploadAttachments(routing, selected, setProgress, (file, remaining) => {
        setAttachments((previous) => [
          file,
          ...(previous ?? []).filter((item) => item.id !== file.id),
        ]);
        setSelected(remaining);
      });
      setProgress('Attachments saved.');
    } catch (failure) {
      setError((failure as Error).message);
      setProgress('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <PaperClipIcon width={18} height={18} aria-hidden="true" />
        <h2>Attachments</h2>
        {attachments && <span className="count">{attachments.length}</span>}
      </div>
      <p className="file-section-intro">Supporting files, including copies added with replies.</p>
      {error && <Notice error>{error}</Notice>}
      <div className="file-list" aria-busy={!attachments && !error}>
        {!attachments && !error && (
          <>
            <LoadingStatus>Loading attachments…</LoadingStatus>
            <Skeleton />
          </>
        )}
        {attachments?.map((file) => (
          <div className="file-item" key={file.id}>
            <ArrowDownTrayIcon width={17} height={17} aria-hidden="true" />
            <div>
              <a href={'/api/v1' + endpoint(routing) + '/' + file.id}>{file.filename}</a>
              <span className="cell-secondary">{fileSize(file.bytes)}</span>
            </div>
          </div>
        ))}
        {attachments?.length === 0 && <p className="cell-secondary">No attachments.</p>}
      </div>
      <form className="form-stack" onSubmit={upload}>
        <AttachmentPicker
          files={selected}
          onChange={setSelected}
          onError={setError}
          disabled={busy || !attachments}
        />
        {progress && <span role="status">{progress}</span>}
        <button
          className="button button-outline"
          disabled={busy || !attachments || !selected.length}
        >
          Upload attachments
        </button>
      </form>
    </section>
  );
}
