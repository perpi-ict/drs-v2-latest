import { ClockIcon, PaperClipIcon } from '@heroicons/react/24/outline';
import type { HistoryEntry } from '@perpi/contracts';
import { dateTime } from '../lib/api';

function milestone(item: HistoryEntry, isPrivate: boolean, specificPerson: string | null) {
  switch (item.changeType) {
    case 'Send': {
      const recipient = specificPerson || item.toOffice;
      return {
        title: 'Document sent',
        summary: recipient
          ? `Sent to ${recipient} for handling in DRS.`
          : 'Sent for handling in DRS.',
      };
    }
    case 'Edit':
      return { title: 'Document edited', summary: 'Updated the document information.' };
    case 'Feedback':
      return { title: 'Reply posted' };
    case 'New PDF':
      return {
        title: 'New main PDF',
        summary: 'A new PDF version reopened the document for approval.',
      };
  }
  switch (item.statusType) {
    case 'Pending':
      return { title: 'Pending', summary: 'The document is awaiting action.' };
    case 'Received':
      return { title: 'Receipt acknowledged', summary: 'Receipt was recorded in DRS.' };
    case 'In Progress':
      return { title: 'Work in progress', summary: 'The document is being handled.' };
    case 'Forward to':
    case 'Return to Sender': {
      const action = item.statusType === 'Forward to' ? 'Forwarded' : 'Returned';
      const destination =
        item.targetOffice || /^(?:Forwarded|Returned) to (.+)$/.exec(item.status)?.[1];
      return {
        title:
          !isPrivate && destination ? `${action} to ${destination}` : `${action} status recorded`,
        summary: isPrivate ? 'The document retains its private routing.' : undefined,
      };
    }
    case 'Completed':
      return { title: 'Completed', summary: 'The document was marked complete.' };
    case 'Archived':
      return { title: 'Archived', summary: 'The document was moved to the archive.' };
    default:
      return { title: item.status };
  }
}

export function DocumentHistory({
  entries,
  documentPath,
  hidden,
  isPrivate,
  specificPerson,
}: {
  entries: HistoryEntry[];
  documentPath: string;
  hidden: boolean;
  isPrivate: boolean;
  specificPerson: string | null;
}) {
  return (
    <section className="panel" hidden={hidden}>
      <div className="panel-heading">
        <ClockIcon width={18} height={18} aria-hidden="true" />
        <h2 id="document-section-2" tabIndex={-1}>
          Document history
        </h2>
      </div>
      <p className="history-intro">
        Routing, status changes, and replies, with the latest activity first.
      </p>
      {entries.length ? (
        <ol className="timeline">
          {entries.map((item) => {
            const { title, summary } = milestone(item, isPrivate, specificPerson);
            return (
              <li key={item.id}>
                <span className="timeline-mark" aria-hidden="true" />
                <div>
                  <div className="timeline-top">
                    <strong>{title}</strong>
                    <time dateTime={item.changeDate}>{dateTime(item.changeDate)}</time>
                  </div>
                  <span className="history-person">
                    {[item.initiatedBy, item.fromOffice].filter(Boolean).join(' · ')}
                  </span>
                  {summary && <p>{summary}</p>}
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
                  {item.replyAttachmentId && (
                    <a
                      className="button button-outline history-attachment"
                      href={'/api/v1' + documentPath + '/attachments/' + item.replyAttachmentId}
                    >
                      <PaperClipIcon width={16} height={16} aria-hidden="true" />
                      Download reply attachment
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="history-intro">No activity has been recorded yet.</p>
      )}
    </section>
  );
}
