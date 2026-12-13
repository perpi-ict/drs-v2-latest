import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import type { QueryRunner } from 'typeorm';
import type { Attachment, User } from '@perpi/contracts';
import { Audit } from '../audit/audit';
import { platformTable } from '../database/database';
import { PrivateStorage, sha256 } from '../signing/storage';
import { MAX_UPLOAD_BYTES } from '../signing/upload-capacity';
import { validatePdf } from '../signing/files';
import { Documents } from './documents';
import { utc } from './domain';

const maxAttachments = 50;
const table = () => platformTable('document_attachments');
const attachment = (row: {
  id: string;
  filename: string;
  byte_size: number;
  created_at: string;
}): Attachment => ({
  id: row.id,
  filename: row.filename,
  bytes: Number(row.byte_size),
  uploadedAt: utc(row.created_at),
});

async function fileType(filename: string, buffer: Buffer) {
  const ext = extname(filename).toLowerCase();
  if (ext === '.pdf') {
    await validatePdf(buffer);
    return 'application/pdf';
  }
  if (ext === '.png' && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    return 'image/png';
  if (['.jpg', '.jpeg'].includes(ext) && buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')))
    return 'image/jpeg';
  throw new BadRequestException('Select a valid PDF, PNG, or JPG file.');
}

async function prepareAttachment(file: Express.Multer.File) {
  if (!file?.buffer.length) throw new BadRequestException('Select a file.');
  if (file.buffer.length > MAX_UPLOAD_BYTES)
    throw new PayloadTooLargeException('A file cannot exceed 15 MB.');
  const filename = Array.from(file.originalname.replace(/[\x00-\x1f\x7f\\/]/g, '_'))
    .slice(-180)
    .join('');
  return {
    filename,
    buffer: file.buffer,
    mime: await fileType(filename, file.buffer),
    digest: sha256(file.buffer),
  };
}

@Injectable()
export class Attachments {
  constructor(
    @Inject(Documents) private readonly documents: Documents,
    @Inject(PrivateStorage) private readonly storage: PrivateStorage,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  async list(user: User, routing: string) {
    await this.documents.row(user, routing);
    const rows = await this.documents.db.query(
      `SELECT id,filename,byte_size,created_at FROM ${table()} WHERE routing_number=? ORDER BY created_at DESC,id DESC`,
      [routing],
    );
    return rows.map(attachment);
  }

  async upload(user: User, routing: string, file: Express.Multer.File) {
    await this.documents.row(user, routing);
    const value = await prepareAttachment(file);
    return this.documents.db.transaction(async (runner) => {
      const { row } = await this.documents.row(user, routing, runner);
      return this.save(runner, user, row.routing_number, value);
    });
  }

  async reply(
    user: User,
    routing: string,
    input: { revision: number; comments: string },
    file?: Express.Multer.File,
  ) {
    if (!input.comments && !file)
      throw new BadRequestException('Write a message or attach a file.');
    await this.documents.row(user, routing);
    const value = file ? await prepareAttachment(file) : undefined;
    return this.documents.db.transaction(async (runner) => {
      const { row } = await this.documents.row(user, routing, runner);
      await this.documents.revision(runner, row, input.revision);
      const saved = value ? await this.save(runner, user, row.routing_number, value) : undefined;
      await this.documents.recordFeedback(runner, user, row, input.comments, saved?.id);
      return { ok: true };
    });
  }

  private async save(
    runner: QueryRunner,
    user: User,
    routing: string,
    { filename, buffer, mime, digest }: Awaited<ReturnType<typeof prepareAttachment>>,
  ) {
    const [existing] = await runner.query(
      `SELECT id,filename,byte_size,created_at FROM ${table()} WHERE routing_number=? AND sha256=? AND filename=?`,
      [routing, digest, filename],
    );
    if (existing) return attachment(existing);
    const [{ total }] = await runner.query(
      `SELECT COUNT(*) total FROM ${table()} WHERE routing_number=?`,
      [routing],
    );
    if (Number(total) >= maxAttachments)
      throw new ConflictException('This document already has 50 attachments.');
    const id = randomUUID();
    const key = `attachments/${id.slice(0, 2)}/${id}`;
    await this.storage.put(key, buffer, mime);
    await runner.query(
      `INSERT INTO ${table()} (id,routing_number,storage_key,filename,mime,byte_size,sha256,uploaded_by,created_at)
         VALUES (?,?,?,?,?,?,?,?,UTC_TIMESTAMP())`,
      [id, routing, key, filename, mime, buffer.length, digest, user.id],
    );
    await this.audit.append(runner, user.id, 'attachment_uploaded', routing, null, {
      id,
      byteSize: buffer.length,
      sha256: digest,
    });
    const [created] = await runner.query(
      `SELECT id,filename,byte_size,created_at FROM ${table()} WHERE id=?`,
      [id],
    );
    return attachment(created);
  }

  async download(user: User, routing: string, id: string) {
    await this.documents.row(user, routing);
    const [row] = await this.documents.db.query(
      `SELECT storage_key,filename,mime,byte_size FROM ${table()} WHERE routing_number=? AND id=?`,
      [routing, id],
    );
    if (!row) throw new NotFoundException('Attachment not found.');
    await this.audit.event(user.id, 'attachment_downloaded', routing);
    return { ...row, stream: await this.storage.open(row.storage_key, Number(row.byte_size)) };
  }
}
