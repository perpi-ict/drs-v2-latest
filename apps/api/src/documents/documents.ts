import {
  Injectable,
  Inject,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { randomInt, createHash } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import type { User, DocumentInput, HandlingMode } from '@perpi/contracts';
import { Database, platformTable } from '../database/database';
import { Audit } from '../audit/audit';
import {
  canAccess,
  documentTypes,
  fromOffices,
  hasResponded,
  isDeliveryRecipient,
  mapDocument,
  officeCodes,
  offices,
  parseStatus,
  utc,
} from './domain';
@Injectable()
export class Documents {
  constructor(
    @Inject(Database) readonly db: Database,
    @Inject(Audit) private readonly audit: Audit,
  ) {}
  async visible(user: User) {
    const [rows, history] = await Promise.all([
      this.db.query(
        `SELECT d.*,COALESCE(m.revision,0) revision FROM documents d LEFT JOIN ${platformTable('document_metadata')} m ON m.routing_number COLLATE utf8mb4_general_ci=d.routing_number WHERE m.deleted_at IS NULL ORDER BY d.created_at DESC,d.id DESC`,
      ),
      this.db.query('SELECT routing_number,status,change_type FROM document_changes'),
    ]);
    const histories = new Map<string, any[]>();
    for (const row of history) {
      const list = histories.get(row.routing_number) || [];
      list.push(row);
      histories.set(row.routing_number, list);
    }
    return rows.filter((row) => canAccess(user, row, histories.get(row.routing_number) || []));
  }
  async list(user: User, query: Record<string, string>) {
    let rows = await this.visible(user);
    const summary: Record<string, number> = {
      Pending: 0,
      Received: 0,
      'In Progress': 0,
      'Return to Sender': 0,
      Completed: 0,
      Archived: 0,
      Active: 0,
    };
    for (const row of rows) {
      const status = parseStatus(row.status).status;
      summary[status] = (summary[status] || 0) + 1;
      if (!['Completed', 'Archived'].includes(status)) summary.Active++;
    }
    rows = rows.filter((row) =>
      query.archive === 'true'
        ? ['Completed', 'Archived'].includes(parseStatus(row.status).status)
        : !['Completed', 'Archived'].includes(parseStatus(row.status).status),
    );
    if (query.search) {
      const search = query.search.toLowerCase();
      rows = rows.filter((row) =>
        [row.routing_number, row.details, row.purpose, row.initiated_by, row.doc_type].some(
          (value) =>
            String(value || '')
              .toLowerCase()
              .includes(search),
        ),
      );
    }
    if (query.status) rows = rows.filter((row) => parseStatus(row.status).status === query.status);
    if (query.office)
      rows = rows.filter(
        (row) => row.from_office === query.office || row.to_office === query.office,
      );
    if (query.docType) rows = rows.filter((row) => row.doc_type === query.docType);
    if (query.tags) rows = rows.filter((row) => row.tags === query.tags);
    if (query.from) rows = rows.filter((row) => utc(row.created_at).slice(0, 10) >= query.from);
    if (query.to) rows = rows.filter((row) => utc(row.created_at).slice(0, 10) <= query.to);
    const page = Math.max(1, Number(query.page) || 1),
      pageSize = 15;
    const pageRows = rows.slice((page - 1) * pageSize, page * pageSize);
    const [deliveries, history] = await Promise.all([
      this.deliveries(user, pageRows),
      pageRows.length
        ? this.db.query(
            `SELECT routing_number,change_type,initiated_by,status FROM document_changes
             WHERE routing_number IN (${pageRows.map(() => '?').join(',')})
             ORDER BY change_date DESC,id DESC`,
            pageRows.map((row) => row.routing_number),
          )
        : [],
    ]);
    return {
      items: pageRows.map((row) => {
        const entries = history.filter((item) => item.routing_number === row.routing_number);
        const delivery = deliveries.get(row.routing_number);
        return {
          ...mapDocument(row),
          unread: Boolean(delivery?.unread),
          needsResponse: this.needsResponse(user, row, entries, Boolean(delivery)),
          hasReplies: entries.some((entry) => entry.change_type === 'Feedback'),
        };
      }),
      total: rows.length,
      page,
      pageSize,
      summary,
    };
  }
  async row(user: User, routing: string, runner?: QueryRunner) {
    const execute = (sql: string, values: any[]) =>
      runner ? runner.query(sql, values) : this.db.query(sql, values);
    const [row] = await execute(
      `SELECT d.*,COALESCE(m.revision,0) revision,m.deleted_at FROM documents d LEFT JOIN ${platformTable('document_metadata')} m ON m.routing_number COLLATE utf8mb4_general_ci=d.routing_number WHERE d.routing_number=?${runner ? ' FOR UPDATE' : ''}`,
      [routing],
    );
    if (!row || row.deleted_at) throw new NotFoundException('Document not found.');
    const history: any[] = await execute(
      `SELECT h.*,c.handling FROM document_changes h LEFT JOIN ${platformTable('document_completion_handling')} c ON c.history_id=h.id
       WHERE h.routing_number=? ORDER BY h.change_date DESC,h.id DESC`,
      [routing],
    );
    if (!canAccess(user, row, history)) throw new NotFoundException('Document not found.');
    return { row, history };
  }
  async detail(user: User, routing: string) {
    const { row, history } = await this.row(user, routing);
    const delivery = (await this.deliveries(user, [row])).get(row.routing_number);
    const files = await this.db.query(
      'SELECT id,version_no,original_filename,byte_size,sha256,is_frozen,kind,created_at FROM document_file_versions WHERE routing_number=? ORDER BY version_no DESC',
      [routing],
    );
    const approvals = await this.db.query(
      'SELECT id,signer_full_name,method,status,created_at,sha256 FROM document_approvals WHERE routing_number=? ORDER BY id DESC',
      [routing],
    );
    return {
      document: mapDocument(row),
      unreadDelivery: delivery?.unread ? delivery.number : undefined,
      needsResponse: this.needsResponse(user, row, history, Boolean(delivery)),
      history: history.map((item) => {
        const status = parseStatus(item.status);
        const attachmentPrefix = this.attachmentPath(row.routing_number);
        const attachmentId = item.doc_link?.startsWith(attachmentPrefix)
          ? item.doc_link.slice(attachmentPrefix.length)
          : '';
        return {
          id: item.id,
          fromOffice: item.from_office,
          initiatedBy: item.initiated_by,
          status: status.label,
          statusType: status.status,
          targetOffice: status.office,
          toOffice: item.to_office,
          details: item.details,
          changeType: item.change_type,
          changeDate: utc(item.change_date),
          handling: item.handling,
          replyAttachmentId:
            item.change_type === 'Feedback' && /^[a-f0-9-]{36}$/.test(attachmentId)
              ? attachmentId
              : undefined,
        };
      }),
      files: files.map((file) => ({
        id: Number(file.id),
        versionNo: file.version_no,
        originalFilename: file.original_filename,
        byteSize: Number(file.byte_size),
        sha256: file.sha256,
        isFrozen: !!file.is_frozen,
        kind: file.kind,
        createdAt: utc(file.created_at),
      })),
      approvals: approvals.map((item) => ({
        id: Number(item.id),
        signerFullName: item.signer_full_name,
        method: item.method,
        status: item.status,
        sha256: item.sha256,
        createdAt: utc(item.created_at),
      })),
    };
  }
  async lookups(user: User) {
    const people = await this.db.query(
      "SELECT full_name,office FROM users WHERE status='active' ORDER BY full_name",
    );
    return {
      offices,
      documentTypes,
      people: people.map((row) => ({ fullName: row.full_name, office: row.office || '' })),
      fromOffices: fromOffices(user),
    };
  }
  private needsResponse(user: User, row: any, history: any[], isRecipient: boolean) {
    return (
      isRecipient &&
      row.tags !== 'FYI' &&
      !hasResponded(user, history, Number(row.is_private) === 1)
    );
  }
  private async deliveries(user: User, rows: any[], runner?: QueryRunner) {
    const received = new Map<string, { number: number; unread: boolean }>();
    if (!rows.length) return received;
    const execute = (sql: string, values: any[]) =>
      runner ? runner.query(sql, values) : this.db.query(sql, values);
    const documents = new Map(rows.map((row) => [row.routing_number, row]));
    const deliveries = await execute(
      `SELECT d.*,r.delivery_no AS read_no FROM ${platformTable('document_deliveries')} d
       LEFT JOIN ${platformTable('document_reads')} r
         ON r.user_id=? AND r.routing_number=d.routing_number
       WHERE d.routing_number IN (${rows.map(() => '?').join(',')})`,
      [user.id, ...documents.keys()],
    );
    for (const delivery of deliveries) {
      const document = documents.get(delivery.routing_number);
      if (document && isDeliveryRecipient(user, document, delivery))
        received.set(delivery.routing_number, {
          number: Number(delivery.delivery_no),
          unread: Number(delivery.read_no) < Number(delivery.delivery_no),
        });
    }
    return received;
  }
  async markRead(user: User, routing: string, delivery: number) {
    await this.db.transaction(async (runner) => {
      const { row } = await this.row(user, routing, runner);
      const current = (await this.deliveries(user, [row], runner)).get(row.routing_number);
      if (!current?.unread || current.number !== delivery) return;
      await runner.query(
        `INSERT INTO ${platformTable('document_reads')} (user_id,routing_number,delivery_no)
         VALUES (?,?,?) ON DUPLICATE KEY UPDATE delivery_no=GREATEST(delivery_no,VALUES(delivery_no))`,
        [user.id, row.routing_number, delivery],
      );
    });
    return { ok: true };
  }
  private async deliver(
    runner: QueryRunner,
    routing: string,
    user: User,
    destination: string,
    includeAttention: boolean,
  ) {
    await runner.query(
      `INSERT INTO ${platformTable('document_deliveries')} (routing_number,to_office,sent_by,include_attention)
       VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE delivery_no=delivery_no+1,
       to_office=VALUES(to_office), sent_by=VALUES(sent_by), include_attention=VALUES(include_attention)`,
      [routing, destination, user.id, Number(includeAttention)],
    );
  }
  async history(
    runner: QueryRunner,
    user: User,
    row: any,
    changeType: string,
    comments?: string,
    actingOffice?: string,
    docLink = row.doc_link,
  ) {
    const inserted = await runner.query(
      'INSERT INTO document_changes (routing_number,from_office,initiated_by,doc_type,details,purpose,to_office,doc_link,status,change_type,change_date) VALUES (?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP())',
      [
        row.routing_number,
        actingOffice || row.from_office,
        user.fullName,
        row.doc_type,
        comments === undefined ? row.details : comments,
        row.purpose,
        row.to_office,
        docLink,
        row.status,
        changeType,
      ],
    );
    return inserted.insertId as number | string;
  }
  async revision(runner: QueryRunner, row: any, expected: number) {
    await runner.query(
      `INSERT IGNORE INTO ${platformTable('document_metadata')} (routing_number) VALUES (?)`,
      [row.routing_number],
    );
    const [metadata] = await runner.query(
      `SELECT revision FROM ${platformTable('document_metadata')} WHERE routing_number=? FOR UPDATE`,
      [row.routing_number],
    );
    if (Number(metadata.revision) !== expected)
      throw new ConflictException('This document changed. Reload before saving.');
    await runner.query(
      `UPDATE ${platformTable('document_metadata')} SET revision=revision+1 WHERE routing_number=?`,
      [row.routing_number],
    );
  }
  async create(user: User, input: DocumentInput, key: string) {
    if (!/^[a-zA-Z0-9-]{16,64}$/.test(key))
      throw new BadRequestException('A request identifier is required.');
    if (!fromOffices(user).includes(input.fromOffice))
      throw new ForbiddenException('You cannot send from this office.');
    if (
      input.isPrivate &&
      (!['office', 'person'].includes(input.recipientType) ||
        !offices.includes(input.privateOffice))
    )
      throw new BadRequestException('Select the private recipient.');
    if (input.isPrivate && input.recipientType === 'person') {
      const matches = await this.db.query(
        "SELECT id FROM users WHERE full_name=? AND office=? AND status='active'",
        [input.specificPerson, input.privateOffice],
      );
      if (matches.length !== 1) throw new BadRequestException('Select an active recipient.');
    }
    if (input.attnUsers.length) {
      const [people] = await Promise.all([
        this.db.query("SELECT full_name FROM users WHERE status='active'"),
      ]);
      if (input.attnUsers.some((name) => !people.some((person) => person.full_name === name)))
        throw new BadRequestException('Select active ATTN recipients.');
    }
    const bodyHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    return this.db.transaction(async (runner) => {
      // Serialize submissions per user; repeated keys return the first successful record.
      await runner.query('SELECT id FROM users WHERE id=? FOR UPDATE', [user.id]);
      const [receipt] = await runner.query(
        `SELECT * FROM ${platformTable('request_receipts')} WHERE user_id=? AND request_key=?`,
        [user.id, key],
      );
      if (receipt) {
        if (receipt.body_hash !== bodyHash)
          throw new ConflictException('This request identifier was already used.');
        return { routingNumber: receipt.routing_number };
      }
      const typeCodes: Record<string, string> = {
        Letters: 'L',
        'MANCOM Matters': 'MANCOM',
        'Attendance Sheet': 'AS',
        'EB Matters': 'EB',
        'Minutes of the Meeting': 'MOM',
      };
      const code = typeCodes[input.docType] || officeCodes[input.fromOffice] || 'DOC';
      let routing = '';
      for (let attempt = 0; attempt < 30; attempt++) {
        const candidate = `PERPI-${code}-${randomInt(0, 1000000).toString().padStart(6, '0')}`;
        const existing = await runner.query('SELECT id FROM documents WHERE routing_number=?', [
          candidate,
        ]);
        if (!existing.length) {
          routing = candidate;
          break;
        }
      }
      if (!routing) throw new ConflictException('Unable to assign a routing number. Try again.');
      const values = {
        routing_number: routing,
        from_office: input.fromOffice,
        initiated_by: user.fullName,
        doc_type: input.docType,
        details: input.details,
        purpose: input.purpose,
        to_office: input.isPrivate ? input.privateOffice : input.toOffice,
        cc_offices: JSON.stringify(input.isPrivate ? [] : input.ccOffices),
        attn_users: JSON.stringify(input.isPrivate ? [] : input.attnUsers),
        tags: input.tags,
        is_private: input.isPrivate ? 1 : 0,
        recipient_type: input.isPrivate ? input.recipientType : null,
        specific_person:
          input.isPrivate && input.recipientType === 'person' ? input.specificPerson : null,
        private_office: input.isPrivate ? input.privateOffice : null,
        doc_link: input.docLink,
        status: 'Pending',
      };
      const columns = Object.keys(values);
      await runner.query(
        `INSERT INTO documents (${columns.map((column) => '`' + column + '`').join(',')},created_at,updated_at) VALUES (${columns.map(() => '?').join(',')},UTC_TIMESTAMP(),UTC_TIMESTAMP())`,
        Object.values(values),
      );
      await runner.query(
        `INSERT INTO ${platformTable('document_metadata')} (routing_number) VALUES (?)`,
        [routing],
      );
      await this.history(runner, user, values, 'Send');
      await this.deliver(runner, routing, user, values.to_office, !input.isPrivate);
      await this.audit.append(runner, user.id, 'document_sent', routing, null, values);
      await runner.query(
        `INSERT INTO ${platformTable('request_receipts')} (user_id,request_key,body_hash,routing_number) VALUES (?,?,?,?)`,
        [user.id, key, bodyHash, routing],
      );
      return { routingNumber: routing };
    });
  }
  async edit(
    user: User,
    routing: string,
    input: { revision: number; docType: string; details: string; purpose: string; tags: string },
  ) {
    await this.db.transaction(async (runner) => {
      const { row } = await this.row(user, routing, runner);
      await this.revision(runner, row, input.revision);
      await runner.query(
        'UPDATE documents SET doc_type=?,details=?,purpose=?,tags=?,updated_at=UTC_TIMESTAMP() WHERE routing_number=?',
        [input.docType, input.details, input.purpose, input.tags, routing],
      );
      const after = {
        ...row,
        doc_type: input.docType,
        details: input.details,
        purpose: input.purpose,
        tags: input.tags,
      };
      await this.history(runner, user, after, 'Edit');
      await this.audit.append(runner, user.id, 'document_edited', routing, row, after);
    });
    return this.detail(user, routing);
  }
  async action(
    user: User,
    routing: string,
    input: {
      revision: number;
      status: string;
      office: string;
      actingOffice: string;
      comments: string;
      handling?: HandlingMode;
    },
  ) {
    if (!fromOffices(user).includes(input.actingOffice))
      throw new ForbiddenException('Select an authorized acting office.');
    let status = input.status;
    if (['Forward to', 'Return to Sender'].includes(status)) {
      if (!offices.includes(input.office)) throw new BadRequestException('Select an office.');
      status = (status === 'Forward to' ? 'F-' : 'R-') + officeCodes[input.office];
    }
    // Compact office codes fit the legacy VARCHAR(50); full metadata remains in the audit.
    if (input.actingOffice) status += ' - ' + officeCodes[input.actingOffice];
    await this.db.transaction(async (runner) => {
      const { row } = await this.row(user, routing, runner);
      await this.revision(runner, row, input.revision);
      if (input.status === 'Completed') {
        const [file] = await runner.query(
          'SELECT * FROM document_file_versions WHERE routing_number=? ORDER BY version_no DESC LIMIT 1 FOR UPDATE',
          [routing],
        );
        if (file && !file.is_frozen)
          throw new ConflictException('Freeze the latest PDF before completing.');
        if (file)
          await runner.query(
            'INSERT INTO document_approvals (routing_number,version_id,sha256,signer_user_id,signer_username,signer_full_name,signer_office,signer_role,method,statement) VALUES (?,?,?,?,?,?,?,?,?,?)',
            [
              routing,
              file.id,
              file.sha256,
              user.id,
              user.username,
              user.fullName,
              input.actingOffice,
              user.role,
              'status_approval',
              'Authenticated completion bound to the frozen PDF SHA-256.',
            ],
          );
        await runner.query(
          `UPDATE ${platformTable('document_metadata')} SET completion_at=UTC_TIMESTAMP() WHERE routing_number=?`,
          [routing],
        );
      }
      await runner.query(
        'UPDATE documents SET status=?,updated_at=UTC_TIMESTAMP() WHERE routing_number=?',
        [status, routing],
      );
      const after = { ...row, status };
      const historyId = await this.history(
        runner,
        user,
        after,
        'Status',
        input.comments || (null as any),
        input.actingOffice,
      );
      if (input.status === 'Completed') {
        await runner.query(
          `INSERT INTO ${platformTable('document_completion_handling')} (history_id,handling) VALUES (?,?)`,
          [historyId, input.handling ?? 'unknown'],
        );
      }
      if (Number(row.is_private) !== 1 && ['Forward to', 'Return to Sender'].includes(input.status))
        await this.deliver(runner, row.routing_number, user, input.office, false);
      await this.audit.append(runner, user.id, 'status_changed', routing, row, {
        ...after,
        comments: input.comments,
        actingOffice: input.actingOffice,
        targetOffice: input.office,
        ...(input.status === 'Completed' && { handling: input.handling ?? 'unknown' }),
      });
    });
    return this.detail(user, routing);
  }
  async feedback(user: User, routing: string, input: { revision: number; comments: string }) {
    await this.db.transaction(async (runner) => {
      const { row } = await this.row(user, routing, runner);
      await this.revision(runner, row, input.revision);
      await this.recordFeedback(runner, user, row, input.comments);
    });
    return { ok: true };
  }
  private attachmentPath(routing: string) {
    return '/api/v1/documents/' + encodeURIComponent(routing) + '/attachments/';
  }
  async recordFeedback(
    runner: QueryRunner,
    user: User,
    row: any,
    comments: string,
    attachmentId?: string,
  ) {
    const link = attachmentId ? this.attachmentPath(row.routing_number) + attachmentId : undefined;
    await this.history(runner, user, row, 'Feedback', comments, user.office, link);
    await this.audit.append(runner, user.id, 'document_feedback', row.routing_number, null, {
      comments,
      ...(attachmentId && { attachmentId }),
    });
  }
  async remove(user: User, routing: string, revision: number) {
    if (user.role !== 'superadmin') throw new ForbiddenException('Access denied.');
    await this.db.transaction(async (runner) => {
      const { row } = await this.row(user, routing, runner);
      await this.revision(runner, row, revision);
      await runner.query(
        `UPDATE ${platformTable('document_metadata')} SET deleted_at=UTC_TIMESTAMP() WHERE routing_number=?`,
        [routing],
      );
      await this.audit.append(runner, user.id, 'document_deleted', routing, row, {
        retained: true,
      });
    });
    return { ok: true };
  }
}
