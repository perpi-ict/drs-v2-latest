import {
  Injectable,
  Inject,
  ServiceUnavailableException,
  BadGatewayException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { timingSafeEqual, createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import type { User } from '@perpi/contracts';
import { Documents } from '../documents/documents';
import { PrivateStorage, sha256 } from './storage';
import { Audit } from '../audit/audit';
import { mapUser } from '../documents/domain';
import { config } from '../config';
@Injectable()
export class Documenso {
  constructor(
    @Inject(Documents) private readonly documents: Documents,
    @Inject(PrivateStorage) private readonly storage: PrivateStorage,
    @Inject(Audit) private readonly audit: Audit,
  ) {}
  available() {
    return Object.values(config.documenso).every(Boolean);
  }
  private requireConfiguration() {
    if (!this.available())
      throw new ServiceUnavailableException('Documenso signing is not configured.');
  }
  private externalId(routing: string, version: any) {
    return `DRS:${routing}:${version.id}:${version.sha256}`;
  }
  private async request(
    path: string,
    body?: FormData | Record<string, unknown>,
    binary = false,
  ): Promise<any> {
    this.requireConfiguration();
    const multipart = body instanceof FormData;
    const response = await fetch(config.documenso.apiUrl.replace(/\/$/, '') + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + config.documenso.apiToken,
        ...(!multipart && body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? (multipart ? body : JSON.stringify(body)) : undefined,
      signal: AbortSignal.timeout(30000),
      redirect: 'error',
    }).catch(() => {
      throw new BadGatewayException('Signing service unavailable.');
    });
    if (!response.ok) throw new BadGatewayException('The signing service rejected the request.');
    if (binary) {
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (!response.body) throw new BadGatewayException('Missing signed PDF.');
      for await (const chunk of response.body as any) {
        size += chunk.length;
        if (size > 40 * 1024 * 1024) throw new BadGatewayException('Signed PDF is too large.');
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    }
    return response.json();
  }
  async start(user: User, routing: string, revision: number) {
    this.requireConfiguration();
    if (!user.email) throw new BadRequestException('An email address is required for signing.');
    const session = await this.documents.db.transaction(async (runner) => {
      const { row } = await this.documents.row(user, routing, runner);
      if (Number(row.revision) !== revision)
        throw new ConflictException('Reload the document before signing.');
      const [file] = await runner.query(
        'SELECT * FROM document_file_versions WHERE routing_number=? ORDER BY version_no DESC LIMIT 1 FOR UPDATE',
        [routing],
      );
      if (!file?.is_frozen) throw new ConflictException('Freeze the latest PDF before signing.');
      const key = `${routing}:${file.id}:${user.id}:${file.sha256}`;
      const [existing] = await runner.query(
        'SELECT * FROM document_signing_sessions WHERE idempotency_key=?',
        [key],
      );
      if (existing && ['sent', 'completed'].includes(existing.status)) return { ...existing, file };
      if (existing?.status === 'pending')
        throw new ConflictException('Signing request is in progress.');
      if (existing)
        await runner.query("UPDATE document_signing_sessions SET status='pending' WHERE id=?", [
          existing.id,
        ]);
      const result =
        existing ||
        (await runner.query(
          "INSERT INTO document_signing_sessions (routing_number,version_id,sha256_pinned,signer_user_id,signer_email,idempotency_key,status) VALUES (?,?,?,?,?,?,'pending')",
          [routing, file.id, file.sha256, user.id, user.email, key],
        ));
      return { id: existing?.id || result.insertId, status: 'pending', file };
    });
    if (session.recipient_token)
      return {
        url:
          config.documenso.publicUrl.replace(/\/$/, '') +
          '/embed/sign/' +
          encodeURIComponent(session.recipient_token),
      };
    try {
      const bytes = await this.storage.get(
        session.file.frozen_relpath || session.file.storage_relpath,
      );
      if (sha256(bytes) !== session.file.sha256)
        throw new ConflictException('PDF integrity verification failed.');
      const form = new FormData();
      form.set(
        'file',
        new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }),
        'document.pdf',
      );
      form.set(
        'payload',
        JSON.stringify({
          type: 'DOCUMENT',
          title: routing,
          externalId: this.externalId(routing, session.file),
          recipients: [
            {
              email: user.email,
              name: user.fullName,
              role: 'SIGNER',
              fields: [
                { type: 'SIGNATURE', page: 1, positionX: 70, positionY: 85, width: 20, height: 8 },
              ],
            },
          ],
          meta: { distributionMethod: 'NONE' },
        }),
      );
      const created = await this.request('/envelope/create', form),
        distributed = await this.request('/envelope/distribute', {
          envelopeId: created.id,
          meta: { distributionMethod: 'NONE' },
        });
      const recipient = distributed.recipients?.find(
        (recipient: any) => recipient.email?.toLowerCase() === user.email!.toLowerCase(),
      );
      if (!created.id || !recipient?.token)
        throw new BadGatewayException('The signing service did not return the assigned signer.');
      await this.documents.db.query(
        "UPDATE document_signing_sessions SET envelope_id=?,recipient_id=?,recipient_token=?,status='sent' WHERE id=? AND status='pending'",
        [String(created.id), String(recipient.id), recipient.token, session.id],
      );
      await this.audit.event(user.id, 'signing_started', routing);
      return {
        url:
          config.documenso.publicUrl.replace(/\/$/, '') +
          '/embed/sign/' +
          encodeURIComponent(recipient.token),
      };
    } catch (error) {
      await this.documents.db.query(
        "UPDATE document_signing_sessions SET status='failed' WHERE id=? AND status='pending'",
        [session.id],
      );
      throw error;
    }
  }
  async sync(user: User, routing: string) {
    this.requireConfiguration();
    await this.documents.row(user, routing);
    const [session] = await this.documents.db.query(
      'SELECT * FROM document_signing_sessions WHERE routing_number=? AND signer_user_id=? ORDER BY id DESC LIMIT 1',
      [routing, user.id],
    );
    if (!session?.envelope_id) throw new BadRequestException('No signing session found.');
    return this.syncSession(session, user);
  }
  private async syncSession(session: any, user: User) {
    if (session.status === 'completed') return { status: 'completed' };
    if (session.status !== 'sent') return { status: session.status };
    const envelope = await this.request('/envelope/' + encodeURIComponent(session.envelope_id));
    if (envelope.status !== 'COMPLETED') return { status: session.status };
    if (
      envelope.externalId !==
      this.externalId(session.routing_number, {
        id: session.version_id,
        sha256: session.sha256_pinned,
      })
    )
      throw new ConflictException('Signed source does not match.');
    const recipient = envelope.recipients?.find(
      (item: any) => item.email?.toLowerCase() === session.signer_email.toLowerCase(),
    );
    if (
      !recipient ||
      recipient.signingStatus !== 'SIGNED' ||
      user.email?.toLowerCase() !== session.signer_email.toLowerCase()
    )
      throw new ConflictException('Signer does not match.');
    const item = envelope.envelopeItems?.[0];
    if (!item?.id) throw new BadGatewayException('Signed PDF is not available.');
    const bytes: Buffer = await this.request(
      '/envelope/item/' + encodeURIComponent(item.id) + '/download?version=signed',
      undefined,
      true,
    );
    try {
      await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false });
    } catch {
      throw new BadGatewayException('The signing service returned an invalid PDF.');
    }
    const key = this.storage.newKey(),
      digest = sha256(bytes);
    await this.storage.put(key, bytes);
    await this.documents.db.transaction(async (runner) => {
      const { row } = await this.documents.row(user, session.routing_number, runner),
        [fresh] = await runner.query(
          'SELECT * FROM document_signing_sessions WHERE id=? FOR UPDATE',
          [session.id],
        );
      if (fresh.status === 'completed') return;
      if (fresh.status !== 'sent') throw new ConflictException('Signing session was superseded.');
      const [latest] = await runner.query(
        'SELECT * FROM document_file_versions WHERE routing_number=? ORDER BY version_no DESC LIMIT 1 FOR UPDATE',
        [session.routing_number],
      );
      if (
        String(latest.id) !== String(session.version_id) ||
        latest.sha256 !== session.sha256_pinned ||
        !latest.is_frozen
      )
        throw new ConflictException('A newer PDF superseded this signing session.');
      if (
        sha256(await this.storage.get(latest.frozen_relpath || latest.storage_relpath)) !==
        session.sha256_pinned
      )
        throw new ConflictException('Frozen PDF integrity verification failed.');
      await this.documents.revision(runner, row, Number(row.revision));
      const result = await runner.query(
        'INSERT INTO document_file_versions (routing_number,version_no,kind,storage_relpath,frozen_relpath,original_filename,mime,byte_size,sha256,source_version_id,source_sha256,is_frozen,frozen_at,frozen_by_user_id,uploaded_by_user_id,uploaded_by_username,uploaded_by_name,uploaded_by_office,uploaded_by_role) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,UTC_TIMESTAMP(),?,?,?,?,?,?)',
        [
          session.routing_number,
          latest.version_no + 1,
          'documenso_signed',
          key,
          key,
          'signed-document.pdf',
          'application/pdf',
          bytes.length,
          digest,
          latest.id,
          latest.sha256,
          user.id,
          user.id,
          user.username,
          user.fullName,
          user.office,
          user.role,
        ],
      );
      await runner.query(
        "UPDATE document_signing_sessions SET status='completed',completed_artifact_version_id=?,completed_artifact_sha256=? WHERE id=?",
        [result.insertId, digest, session.id],
      );
      await runner.query(
        'UPDATE document_file_state SET latest_version_id=?,latest_sha256=?,frozen_version_id=?,frozen_sha256=?,documenso_signed_version_id=?,documenso_signed_sha256=?,completed_source_sha256=? WHERE routing_number=?',
        [
          result.insertId,
          digest,
          result.insertId,
          digest,
          result.insertId,
          digest,
          latest.sha256,
          session.routing_number,
        ],
      );
      await runner.query(
        'INSERT INTO document_approvals (routing_number,version_id,sha256,signer_user_id,signer_username,signer_full_name,signer_office,signer_role,method,statement) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [
          session.routing_number,
          result.insertId,
          digest,
          user.id,
          user.username,
          user.fullName,
          user.office,
          user.role,
          'documenso',
          'Provider-confirmed electronic signature, linked to its frozen source PDF.',
        ],
      );
      await this.audit.append(runner, user.id, 'signing_completed', session.routing_number, null, {
        sessionId: session.id,
        sourceSha256: latest.sha256,
        sha256: digest,
      });
    });
    return { status: 'completed' };
  }
  async webhook(secret: string, raw: Buffer, body: any) {
    this.requireConfiguration();
    const expected = Buffer.from(config.documenso.webhookSecret),
      actual = Buffer.from(secret || '');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual))
      throw new ForbiddenException('Invalid webhook authentication.');
    const digest = createHash('sha256').update(raw).digest('hex');
    const [existing] = await this.documents.db.query(
      'SELECT outcome FROM document_signing_events WHERE body_sha256=?',
      [digest],
    );
    if (existing) return { ok: true };
    const [session] = await this.documents.db.query(
      'SELECT * FROM document_signing_sessions WHERE envelope_id=? ORDER BY id DESC LIMIT 1',
      [String(body?.payload?.envelopeId || '')],
    );
    let outcome = 'ignored';
    if (session && body?.event === 'DOCUMENT_COMPLETED') {
      const [row] = await this.documents.db.query('SELECT * FROM users WHERE id=?', [
        session.signer_user_id,
      ]);
      if (row && row.status === 'active')
        outcome = (await this.syncSession(session, mapUser(row))).status;
    }
    await this.documents.db.query(
      'INSERT IGNORE INTO document_signing_events (session_id,envelope_id,event_name,body_sha256,outcome) VALUES (?,?,?,?,?)',
      [
        session?.id || null,
        session?.envelope_id || null,
        String(body?.event || 'unknown').slice(0, 64),
        digest,
        outcome,
      ],
    );
    return { ok: true };
  }
}
