import type { DocumentRecord, User, Role } from '@perpi/contracts';
export const officeCodes: Record<string, string> = {
  'Office of the Executive Director': 'OED',
  'Administrative and Finance Division': 'AFD',
  'Technical Advisory and Extension Division': 'TAED',
  'Research Development and Policy Utilization Division': 'RDPUD',
  Secretariat: 'SEC',
  'BAC (Bids and Awards Committee)': 'BAC',
  ICT: 'ICT',
  External: 'EXT',
};
export const offices = Object.keys(officeCodes);
export const documentTypes = [
  'Memorandum',
  'Letters',
  'MANCOM Matters',
  'Attendance Sheet',
  'EB Matters',
  'Minutes of the Meeting',
  'Others',
];
export const statuses = [
  'Pending',
  'Received',
  'In Progress',
  'Forward to',
  'Return to Sender',
  'Completed',
  'Archived',
];
export const tags = ['', 'For Signature', 'For Review', 'FYI'];
export function stringArray(value: unknown): string[] {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}
export function utc(value: string | Date): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z').toISOString();
}
export function parseStatus(value: string | null): {
  status: string;
  label: string;
  office: string | null;
} {
  const raw = value || 'Pending';
  const resolveOffice = (text: string) =>
    offices.find(
      (office) =>
        text === office ||
        text === officeCodes[office] ||
        (text.length >= 15 && office.startsWith(text)),
    ) || null;
  const [main, suffix] = raw.split(' - ', 2);
  for (const [prefix, status, label] of [
    ['F-', 'Forward to', 'Forwarded to'],
    ['R-', 'Return to Sender', 'Returned to'],
    ['Forwarded to ', 'Forward to', 'Forwarded to'],
    ['Returned to ', 'Return to Sender', 'Returned to'],
  ] as const) {
    if (main.startsWith(prefix)) {
      const target = main.slice(prefix.length);
      return { status, label: `${label} ${target}`, office: resolveOffice(target) };
    }
  }
  if (main === 'Forward to' || main === 'Return to Sender')
    return { status: main, label: raw, office: suffix ? resolveOffice(suffix) : null };
  return {
    status: statuses.includes(main) ? main : raw,
    label: raw,
    office: suffix ? resolveOffice(suffix) : null,
  };
}
export const isGlobal = (user: User) =>
  user.role === 'superadmin' || user.role === 'document_controller';
export function isDeliveryRecipient(
  user: User,
  row: {
    status: string | null;
    is_private: unknown;
    recipient_type: unknown;
    specific_person: unknown;
    attn_users: unknown;
  },
  delivery: { sent_by: number; to_office: string; include_attention: number },
): boolean {
  if (user.status !== 'active' || delivery.sent_by === user.id) return false;
  if (['Completed', 'Archived'].includes(parseStatus(row.status).status)) return false;
  if (Number(row.is_private) === 1) {
    return row.recipient_type === 'person'
      ? row.specific_person === user.fullName
      : row.recipient_type === 'office' && delivery.to_office === user.office;
  }
  return (
    delivery.to_office === user.office ||
    (Boolean(delivery.include_attention) && stringArray(row.attn_users).includes(user.fullName))
  );
}
export function hasResponded(
  user: Pick<User, 'fullName'>,
  history: { change_type: string | null; initiated_by: string | null; status: string | null }[],
  isPrivate: boolean,
): boolean {
  for (const entry of history) {
    if (entry.change_type === 'Feedback' && entry.initiated_by === user.fullName) return true;
    const status = parseStatus(entry.status).status;
    if (
      entry.change_type === 'Send' ||
      (!isPrivate &&
        entry.change_type === 'Status' &&
        ['Forward to', 'Return to Sender'].includes(status))
    )
      return false;
  }
  return false;
}
export function canAccess(user: User, row: any, history: any[]): boolean {
  if (user.status !== 'active') return false;
  if (isGlobal(user)) return true;
  const own = row.initiated_by === user.fullName;
  if (Number(row.is_private) === 1) {
    if (row.recipient_type === 'person') return own || row.specific_person === user.fullName;
    if (row.recipient_type === 'office') return own || row.to_office === user.office;
    return false;
  }
  if (
    own ||
    stringArray(row.attn_users).includes(user.fullName) ||
    user.allowedDocTypes.includes(row.doc_type)
  )
    return true;
  const eligible = [user.office, ...user.allowedOffices].filter(Boolean);
  return eligible.some(
    (office) =>
      row.from_office === office ||
      row.to_office === office ||
      stringArray(row.cc_offices).includes(office) ||
      parseStatus(row.status).office === office ||
      history.some(
        (item) => item.change_type !== 'Feedback' && parseStatus(item.status).office === office,
      ),
  );
}
export function mapUser(row: any): User {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: (['superadmin', 'document_controller'].includes(row.role) ? row.role : 'user') as Role,
    office: row.office || '',
    allowedOffices: stringArray(row.allowed_offices),
    allowedDocTypes: stringArray(row.allowed_doc_types),
    status: row.status === 'disabled' ? 'disabled' : 'active',
    email: row.email,
  };
}
export function mapDocument(row: any, now = new Date()): DocumentRecord {
  const parsed = parseStatus(row.status),
    createdAt = utc(row.created_at),
    updatedAt = utc(row.updated_at);
  const end = ['Completed', 'Archived'].includes(parsed.status) ? new Date(updatedAt) : now;
  // Calendar days in Asia/Manila, matching DATEDIFF rather than elapsed 24-hour blocks.
  const day = (date: Date) => Math.floor((date.getTime() + 8 * 3600000) / 86400000);
  return {
    id: row.id,
    routingNumber: row.routing_number,
    fromOffice: row.from_office,
    initiatedBy: row.initiated_by,
    docType: row.doc_type,
    details: row.details,
    purpose: row.purpose,
    toOffice: row.to_office,
    ccOffices: stringArray(row.cc_offices),
    tags: row.tags,
    attnUsers: stringArray(row.attn_users),
    isPrivate: Number(row.is_private) === 1,
    recipientType: row.recipient_type,
    specificPerson: row.specific_person,
    privateOffice: row.private_office,
    docLink: row.doc_link,
    rawStatus: row.status,
    status: parsed.status,
    statusLabel: parsed.label,
    createdAt,
    updatedAt,
    daysPending: Math.max(0, day(end) - day(new Date(createdAt))),
    revision: Number(row.revision || 0),
  };
}
export function fromOffices(user: User): string[] {
  return isGlobal(user)
    ? offices
    : [...new Set([user.office, ...user.allowedOffices].filter(Boolean))];
}
