export type Role = 'superadmin' | 'document_controller' | 'user';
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
  details: string | null;
  changeType: string | null;
  changeDate: string;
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
  history: HistoryEntry[];
  files: FileVersion[];
  approvals: Approval[];
  signingAvailable: boolean;
}
export interface DocumentList {
  items: (DocumentRecord & { unread?: boolean })[];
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
