import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type {
  AdoptionCounts,
  AdoptionReport,
  OfficeAdoption,
  User,
  UserAdoption,
} from '@perpi/contracts';
import { Database, platformTable } from '../database/database';
import { offices } from '../documents/domain';

const fields = ['sent', 'digital', 'actions', 'completed', 'paperless', 'paperUsed'] as const;
const counts = (): AdoptionCounts => ({
  sent: 0,
  digital: 0,
  actions: 0,
  completed: 0,
  paperless: 0,
  paperUsed: 0,
});
const officeCounts = (office: string): OfficeAdoption => ({
  office,
  ...counts(),
  activeStaff: 0,
  eligibleStaff: 0,
});
const manilaOffset = 8 * 3_600_000;

export function adoptionPeriod(month?: string, now = new Date()) {
  const selected = month ?? new Date(now.getTime() + manilaOffset).toISOString().slice(0, 7);
  if (!/^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(selected))
    throw new BadRequestException('Select a valid reporting month.');
  const [year, monthNumber] = selected.split('-').map(Number);
  const startOf = (index: number) =>
    new Date(Date.UTC(year, index, 1) - manilaOffset).toISOString().slice(0, 19).replace('T', ' ');
  return { month: selected, from: startOf(monthNumber - 1), to: startOf(monthNumber) };
}

type ActivityRow = Partial<Record<(typeof fields)[number], number | string>> & {
  office: string | null;
  name: string | null;
};
function add(
  target: AdoptionCounts,
  row: Partial<Record<(typeof fields)[number], number | string>>,
) {
  for (const key of fields) target[key] += Number(row[key] ?? 0);
}

@Injectable()
export class Adoption {
  constructor(@Inject(Database) private readonly db: Database) {}

  private async activity(
    period: ReturnType<typeof adoptionPeriod>,
    name?: string,
  ): Promise<ActivityRow[]> {
    const metadata = platformTable('document_metadata');
    const fileAttachments = platformTable('document_attachments');
    const handling = platformTable('document_completion_handling');
    const records = `documents d LEFT JOIN ${metadata} m ON m.routing_number COLLATE utf8mb4_general_ci=d.routing_number`;
    const history = `${records} JOIN document_changes h ON h.routing_number=d.routing_number`;
    const person = (column: string) =>
      name === undefined ? '' : ` AND ${column}=? AND BINARY ${column}=BINARY ?`;
    const params = [period.from, period.to, ...(name === undefined ? [] : [name, name])];
    const isCompleted = "(h.status='Completed' OR h.status LIKE 'Completed - %')";
    const results = await Promise.all([
      this.db.query(
        `SELECT d.from_office office,d.initiated_by name,COUNT(*) sent,
          SUM(CASE WHEN TRIM(COALESCE(d.doc_link,'')) REGEXP '^https?://[^/[:space:]]'
            OR EXISTS (SELECT 1 FROM document_file_versions f WHERE f.routing_number=d.routing_number COLLATE utf8mb4_unicode_ci)
            OR EXISTS (SELECT 1 FROM ${fileAttachments} f WHERE f.routing_number=d.routing_number COLLATE utf8mb4_unicode_ci)
          THEN 1 ELSE 0 END) digital
          FROM ${records} WHERE m.deleted_at IS NULL AND d.created_at>=? AND d.created_at<?${person('d.initiated_by')}
          GROUP BY office,name`,
        params,
      ),
      this.db.query(
        `SELECT h.from_office office,h.initiated_by name,COUNT(*) actions
          FROM ${history} WHERE m.deleted_at IS NULL AND h.change_date>=? AND h.change_date<?
          AND h.change_type IN ('Status','Edit','Feedback')${person('h.initiated_by')}
          GROUP BY office,name`,
        params,
      ),
      this.db.query(
        `WITH ordered AS (
           SELECT h.id,h.routing_number,h.change_date,h.change_type,h.from_office office,
             h.initiated_by name,${isCompleted} AS completed,
             LAG(${isCompleted},1) OVER (PARTITION BY h.routing_number ORDER BY h.change_date,h.id) AS prior_complete
           FROM ${history}
           WHERE m.deleted_at IS NULL AND h.change_date<? AND NOT (h.change_type <=> 'Feedback')
         ), selected AS (
           SELECT ordered.*, ROW_NUMBER() OVER(PARTITION BY routing_number ORDER BY change_date DESC,id DESC) AS position
           FROM ordered WHERE change_date>=? AND completed=1
             AND (change_type='Status' OR (change_type='Edit' AND COALESCE(prior_complete,0)=0))
         )
         SELECT s.office,s.name,COUNT(*) completed,
           SUM(CASE WHEN c.handling='paperless' THEN 1 ELSE 0 END) paperless,
           SUM(CASE WHEN c.handling='paper_used' THEN 1 ELSE 0 END) paperUsed
         FROM selected s LEFT JOIN ${handling} c ON c.history_id=s.id
         WHERE s.position=1${person('s.name')}
         GROUP BY s.office,s.name`,
        [period.to, period.from, ...(name === undefined ? [] : [name, name])],
      ),
    ]);
    return results.flat();
  }

  async personal(user: User) {
    const period = adoptionPeriod();
    const result = counts();
    for (const row of await this.activity(period, user.fullName)) add(result, row);
    return { month: period.month, counts: result };
  }

  async report(month?: string): Promise<AdoptionReport> {
    const period = adoptionPeriod(month);
    const [activity, roster] = await Promise.all([
      this.activity(period),
      this.db.query(
        "SELECT id,full_name,office FROM users WHERE status='active' ORDER BY full_name,id",
      ),
    ]);
    const unit = (office: string | null) => office || 'Unassigned';
    const groups = new Map(offices.map((office) => [office, officeCounts(office)]));
    const byName = new Map<string, AdoptionCounts>();
    const total = officeCounts('');
    const findOffice = (name: string) => {
      if (!groups.has(name)) groups.set(name, officeCounts(name));
      return groups.get(name)!;
    };
    for (const row of activity) {
      add(total, row);
      add(findOffice(unit(row.office)), row);
      if (row.name) {
        if (!byName.has(row.name)) byName.set(row.name, counts());
        add(byName.get(row.name)!, row);
      }
    }
    const users: UserAdoption[] = roster.map((entry) => {
      const office = unit(entry.office);
      const values = byName.get(entry.full_name) ?? counts();
      const group = findOffice(office);
      group.eligibleStaff++;
      total.eligibleStaff++;
      if (values.sent > 0 || values.actions > 0) {
        group.activeStaff++;
        total.activeStaff++;
      }
      return { id: Number(entry.id), name: entry.full_name, office, ...values };
    });
    return {
      month: period.month,
      total,
      offices: [...groups.values()].sort((a, b) => a.office.localeCompare(b.office)),
      users,
    };
  }
}
