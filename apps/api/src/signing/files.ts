import {
  Injectable,
  Inject,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import type { User } from '@perpi/contracts';
import { MAX_UPLOAD_BYTES } from './upload-capacity';
import { Documents } from '../documents/documents';
import { Audit } from '../audit/audit';
import { PrivateStorage, sha256 } from './storage';
import { parseStatus } from '../documents/domain';
export async function validatePdf(bytes: Buffer) {
  if (
    !bytes.length ||
    bytes.length > MAX_UPLOAD_BYTES ||
    !bytes.subarray(0, 8).toString('ascii').startsWith('%PDF-')
  )
    throw new BadRequestException('Select a valid PDF of 15 MB or less.');
  try {
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false });
    if (pdf.getPageCount() < 1) throw new Error();
    for (const [, object] of pdf.context.enumerateIndirectObjects())
      if (
        /\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA|RichMedia|XFA)\b/.test(
          object.toString(),
        )
      )
        throw new Error();
  } catch {
    throw new BadRequestException(
      'This PDF is encrypted, damaged, or contains unsupported active content.',
    );
  }
}
@Injectable()
export class Files {
  constructor(
    @Inject(Documents) private readonly documents: Documents,
    @Inject(PrivateStorage) private readonly storage: PrivateStorage,
    @Inject(Audit) private readonly audit: Audit,
  ) {}
  async upload(
    user: User,
    routing: string,
    file: Express.Multer.File,
    revision: number,
    kind = 'source',
    sourceVersion?: any,
  ) {
    if (!file) throw new BadRequestException('Select a PDF.');
    await validatePdf(file.buffer);
    await this.documents.row(user, routing);
    const key = this.storage.newKey(),
      digest = sha256(file.buffer);
    // Bytes are stored exclusively before committing references; a failed transaction cannot create a missing referenced file.
    await this.storage.put(key, file.buffer);
    await this.documents.db.transaction(async (runner) => {
      const { row } = await this.documents.row(user, routing, runner);
      await this.documents.revision(runner, row, revision);
      const [version] = await runner.query(
        'SELECT COALESCE(MAX(version_no),0)+1 next FROM document_file_versions WHERE routing_number=?',
        [routing],
      );
      const result = await runner.query(
        'INSERT INTO document_file_versions (routing_number,version_no,kind,storage_relpath,original_filename,mime,byte_size,sha256,source_version_id,source_sha256,uploaded_by_user_id,uploaded_by_username,uploaded_by_name,uploaded_by_office,uploaded_by_role) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [
          routing,
          version.next,
          kind,
          key,
          file.originalname.replace(/[\r\n\\/]/g, '_').slice(0, 255),
          'application/pdf',
          file.buffer.length,
          digest,
          sourceVersion?.id || null,
          sourceVersion?.sha256 || null,
          user.id,
          user.username,
          user.fullName,
          user.office || null,
          user.role,
        ],
      );
      await runner.query(
        "UPDATE document_approvals SET status='superseded',superseded_at=UTC_TIMESTAMP(),superseded_reason='A newer PDF version was uploaded.' WHERE routing_number=? AND status='active'",
        [routing],
      );
      await runner.query(
        "UPDATE document_signing_sessions SET status='superseded' WHERE routing_number=? AND status IN ('created','sent','pending')",
        [routing],
      );
      await runner.query(
        'INSERT INTO document_file_state (routing_number,original_version_id,original_sha256,latest_version_id,latest_sha256) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE latest_version_id=VALUES(latest_version_id),latest_sha256=VALUES(latest_sha256),frozen_version_id=NULL,frozen_sha256=NULL',
        [routing, result.insertId, digest, result.insertId, digest],
      );
      if (['Completed', 'Archived'].includes(parseStatus(row.status).status)) {
        await runner.query(
          "UPDATE documents SET status='Pending',updated_at=UTC_TIMESTAMP() WHERE routing_number=?",
          [routing],
        );
        await this.documents.history(runner, user, { ...row, status: 'Pending' }, 'New PDF');
      }
      await this.audit.append(runner, user.id, 'pdf_uploaded', routing, null, {
        versionId: result.insertId,
        sha256: digest,
        kind,
        byteSize: file.buffer.length,
      });
      await runner.query(
        'INSERT INTO document_file_audit (routing_number,version_id,sha256,action,actor_user_id,actor_username,actor_full_name,actor_office,actor_role) VALUES (?,?,?,?,?,?,?,?,?)',
        [
          routing,
          result.insertId,
          digest,
          'upload',
          user.id,
          user.username,
          user.fullName,
          user.office,
          user.role,
        ],
      );
    });
    return this.documents.detail(user, routing);
  }
  async freeze(user: User, routing: string, revision: number) {
    await this.documents.db.transaction(async (runner) => {
      const { row } = await this.documents.row(user, routing, runner);
      await this.documents.revision(runner, row, revision);
      const [file] = await runner.query(
        'SELECT * FROM document_file_versions WHERE routing_number=? ORDER BY version_no DESC LIMIT 1 FOR UPDATE',
        [routing],
      );
      if (!file) throw new NotFoundException('Upload a PDF first.');
      const bytes = await this.storage.get(file.storage_relpath);
      if (sha256(bytes) !== file.sha256)
        throw new ConflictException('PDF integrity verification failed.');
      await runner.query(
        'UPDATE document_file_versions SET is_frozen=1,frozen_at=UTC_TIMESTAMP(),frozen_by_user_id=?,frozen_relpath=storage_relpath WHERE id=?',
        [user.id, file.id],
      );
      await runner.query(
        'UPDATE document_file_state SET frozen_version_id=?,frozen_sha256=? WHERE routing_number=?',
        [file.id, file.sha256, routing],
      );
      await this.audit.append(runner, user.id, 'pdf_frozen', routing, null, {
        versionId: file.id,
        sha256: file.sha256,
      });
    });
    return this.documents.detail(user, routing);
  }
  async download(user: User, routing: string, id: number) {
    await this.documents.row(user, routing);
    const [file] = await this.documents.db.query(
      'SELECT * FROM document_file_versions WHERE id=? AND routing_number=?',
      [id, routing],
    );
    if (!file) throw new NotFoundException('PDF not found.');
    const bytes = await this.storage.get(file.storage_relpath);
    if (sha256(bytes) !== file.sha256)
      throw new ConflictException('PDF integrity verification failed.');
    await this.audit.event(user.id, 'pdf_downloaded', routing);
    return { file, bytes };
  }
}
