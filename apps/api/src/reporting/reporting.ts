import { Injectable, Inject } from '@nestjs/common';
import type { User, Reports, PersonalActivity } from '@perpi/contracts';
import { Documents } from '../documents/documents';
import { platformTable } from '../database/database';
import { mapDocument, parseStatus, utc } from '../documents/domain';
@Injectable()
export class Reporting {
  constructor(@Inject(Documents) private readonly documents: Documents) {}
  async personal(user: User): Promise<PersonalActivity> {
    const documents = `documents d LEFT JOIN ${platformTable('document_metadata')} m
      ON m.routing_number COLLATE utf8mb4_general_ci=d.routing_number`;
    const own = 'm.deleted_at IS NULL AND d.initiated_by=? AND BINARY d.initiated_by=BINARY ?';
    const feedback = `${documents} JOIN document_changes h ON h.routing_number=d.routing_number
       WHERE ${own} AND h.change_type='Feedback' AND h.details IS NOT NULL
       AND BINARY COALESCE(h.initiated_by,'') <> BINARY ?`;
    const name = [user.fullName, user.fullName];
    const query = (sql: string, params = name) => this.documents.db.query(sql, params);
    const [counts, recent, notes, totals] = await Promise.all([
      query(`SELECT d.status, COUNT(*) total FROM ${documents} WHERE ${own} GROUP BY d.status`),
      query(`SELECT d.routing_number,d.status,d.created_at FROM ${documents} WHERE ${own}
        ORDER BY d.created_at DESC,d.id DESC LIMIT 8`),
      query(
        `SELECT h.id,d.routing_number,h.initiated_by,LEFT(h.details,400) comments,h.change_date
         FROM ${feedback} ORDER BY h.change_date DESC,h.id DESC LIMIT 8`,
        [...name, user.fullName],
      ),
      query(`SELECT COUNT(*) total FROM ${feedback}`, [...name, user.fullName]),
    ]);
    const statuses = new Map<string, number>();
    let sent = 0;
    for (const row of counts) {
      const status = parseStatus(row.status).status;
      const count = Number(row.total);
      statuses.set(status, (statuses.get(status) ?? 0) + count);
      sent += count;
    }
    const completed = statuses.get('Completed') ?? 0;
    const archived = statuses.get('Archived') ?? 0;
    return {
      sent,
      completed,
      archived,
      open: sent - completed - archived,
      feedbackCount: Number(totals[0]?.total ?? 0),
      statuses: Array.from(statuses, ([status, count]) => ({ status, count })).sort(
        (a, b) => b.count - a.count,
      ),
      recent: recent.map((row) => {
        const status = parseStatus(row.status);
        return {
          routingNumber: row.routing_number,
          status: status.status,
          statusLabel: status.label,
          createdAt: utc(row.created_at),
        };
      }),
      feedback: notes.map((row) => ({
        id: String(row.id),
        routingNumber: row.routing_number,
        author: row.initiated_by ?? '',
        comments: row.comments,
        date: utc(row.change_date),
      })),
    };
  }
  async report(user: User, from?: string, to?: string): Promise<Reports> {
    let rows = (await this.documents.visible(user)).map((row) => mapDocument(row));
    if (from) rows = rows.filter((row) => row.createdAt.slice(0, 10) >= from);
    if (to) rows = rows.filter((row) => row.createdAt.slice(0, 10) <= to);
    const groups = (key: 'fromOffice' | 'initiatedBy') =>
      Array.from(new Set(rows.map((row) => row[key])))
        .map((name) => {
          const items = rows.filter((row) => row[key] === name),
            completed = items.filter((row) => row.status === 'Completed');
          return {
            name,
            total: items.length,
            completed: completed.length,
            averageDays: completed.length
              ? Math.round(
                  (completed.reduce((sum, row) => sum + row.daysPending, 0) / completed.length) *
                    10,
                ) / 10
              : 0,
          };
        })
        .sort((a, b) => b.total - a.total);
    const completed = rows.filter((row) => row.status === 'Completed');
    return {
      total: rows.length,
      active: rows.filter((row) => !['Completed', 'Archived'].includes(row.status)).length,
      completed: completed.length,
      archived: rows.filter((row) => row.status === 'Archived').length,
      averageDays: completed.length
        ? Math.round(
            (completed.reduce((sum, row) => sum + row.daysPending, 0) / completed.length) * 10,
          ) / 10
        : 0,
      offices: groups('fromOffice'),
      users: groups('initiatedBy'),
      documents: rows,
    };
  }
}
