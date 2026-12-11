import { Injectable, Inject } from '@nestjs/common';
import type { User, Reports } from '@perpi/contracts';
import { Documents } from '../documents/documents';
import { mapDocument } from '../documents/domain';
@Injectable()
export class Reporting {
  constructor(@Inject(Documents) private readonly documents: Documents) {}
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
