export type Role = 'superadmin' | 'document_controller' | 'user';
export type HandlingMode = 'paperless' | 'paper_used' | 'unknown';
export interface AdoptionCounts {
  sent: number;
  digital: number;
  actions: number;
  completed: number;
  paperless: number;
  paperUsed: number;
}
export interface OfficeAdoption extends AdoptionCounts {
  office: string;
  activeStaff: number;
  eligibleStaff: number;
}
export interface UserAdoption extends AdoptionCounts {
  id: number;
  name: string;
  office: string;
}
export interface AdoptionReport {
  month: string;
  total: OfficeAdoption;
  offices: OfficeAdoption[];
  users: UserAdoption[];
}

export interface Attachment {
  id: string;
  filename: string;
  bytes: number;
  uploadedAt: string;
}
export interface PersonalActivity {
  sent: number;
  open: number;
  completed: number;
  archived: number;
  feedbackCount: number;
  statuses: { status: string; count: number }[];
  recent: { routingNumber: string; status: string; statusLabel: string; createdAt: string }[];
  feedback: { id: string; routingNumber: string; author: string; comments: string; date: string }[];
  adoption?: { month: string; counts: AdoptionCounts };
}
export interface User {
  id: number;
  username: string;
  fullName: string;
  role: Role;
  office: string;
  allowedOffices: string[];
  allowedDocTypes: string[];
  status: 'active' | 'disabled';
  email: string | null;
}
export interface DocumentRecord {
  id: number;
  routingNumber: string;
  fromOffice: string;
  initiatedBy: string;
  docType: string;
  details: string | null;
  purpose: string | null;
  toOffice: string | null;
  ccOffices: string[];
  tags: string | null;
  attnUsers: string[];
  isPrivate: boolean;
  recipientType: string | null;
  specificPerson: string | null;
  privateOffice: string | null;
  docLink: string | null;
  rawStatus: string | null;
  status: string;
  statusLabel: string;
  createdAt: string;
  updatedAt: string;
  daysPending: number;
  revision: number;
}
export interface DocumentInput {
  fromOffice: string;
  docType: string;
  details: string;
  purpose: string;
  toOffice: string;
  ccOffices: string[];
  attnUsers: string[];
  tags: string;
  isPrivate: boolean;
  recipientType: string;
  specificPerson: string;
  privateOffice: string;
  docLink: string;
}
export interface HistoryEntry {
  id: number;
  fromOffice: string | null;
  initiatedBy: string | null;
  status: string;
  statusType: string;
  targetOffice: string | null;
  toOffice: string | null;
  details: string | null;
  changeType: string | null;
  changeDate: string;
  handling?: HandlingMode | null;
  replyAttachmentId?: string;
}
export interface FileVersion {
  id: number;
  versionNo: number;
  originalFilename: string;
  byteSize: number;
  sha256: string;
  isFrozen: boolean;
  kind: string;
  createdAt: string;
}
export interface Approval {
  id: number;
  signerFullName: string;
  method: string;
  status: string;
  createdAt: string;
  sha256: string;
}
export interface DocumentDetail {
  document: DocumentRecord;
  unreadDelivery?: number;
  needsResponse: boolean;
  history: HistoryEntry[];
  files: FileVersion[];
  approvals: Approval[];
  signingAvailable: boolean;
}
export interface DocumentList {
  items: (DocumentRecord & { unread?: boolean; needsResponse?: boolean; hasReplies?: boolean })[];
  total: number;
  page: number;
  pageSize: number;
  summary: Record<string, number>;
}
export interface Lookups {
  offices: string[];
  documentTypes: string[];
  people: { fullName: string; office: string }[];
  fromOffices: string[];
}
export interface Reports {
  total: number;
  active: number;
  completed: number;
  archived: number;
  averageDays: number;
  offices: { name: string; total: number; completed: number; averageDays: number }[];
  users: { name: string; total: number; completed: number; averageDays: number }[];
  documents: DocumentRecord[];
}
