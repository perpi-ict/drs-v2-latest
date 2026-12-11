import { Inject, Injectable } from '@nestjs/common';
import { Database, platformTable } from '../database/database';
@Injectable()
export class Metrics {
  constructor(@Inject(Database) private readonly db: Database) {}
  async get() {
    const scope = `WITH scoped AS (SELECT d.* FROM documents d LEFT JOIN ${platformTable('document_metadata')} m ON m.routing_number COLLATE utf8mb4_general_ci=d.routing_number WHERE m.deleted_at IS NULL), history AS (SELECT h.* FROM document_changes h JOIN scoped d ON d.routing_number=h.routing_number WHERE NOT (h.change_type <=> 'Feedback'))`;
    const processed = (column: string, limit: number) =>
      this.db.query(
        `${scope} SELECT h.${column} name,COUNT(DISTINCT h.routing_number) documents FROM history h JOIN scoped d ON d.routing_number=h.routing_number WHERE (d.status LIKE 'Completed%' OR d.status LIKE 'Archived%') AND h.change_date=(SELECT MAX(last.change_date) FROM history last WHERE last.routing_number=h.routing_number) GROUP BY h.${column} ORDER BY documents DESC,name LIMIT ${limit}`,
      );
    const segments = `SELECT h.routing_number,h.from_office,h.initiated_by,TIMESTAMPDIFF(HOUR,previous.change_date,h.change_date) hours FROM history h JOIN history previous ON previous.routing_number=h.routing_number AND previous.change_date=(SELECT MAX(p.change_date) FROM history p WHERE p.routing_number=h.routing_number AND p.change_date<h.change_date) WHERE TIMESTAMPDIFF(HOUR,previous.change_date,h.change_date)>0`;
    const times = (column: string, limit: number) =>
      this.db.query(
        `${scope} SELECT ${column} name,ROUND(AVG(hours)/24,1) averageDays,COUNT(DISTINCT routing_number) documents FROM (${segments}) segments WHERE ${column} IS NOT NULL AND ${column}<>'' GROUP BY ${column} HAVING documents>=2 ORDER BY averageDays ASC,name LIMIT ${limit}`,
      );
    const [users, offices, officeTimes, fastestUsers, fastestOffice] = await Promise.all([
      processed('initiated_by', 10),
      processed('from_office', 20),
      times('from_office', 20),
      times('initiated_by', 5),
      this.db.query(
        `${scope} SELECT name,ROUND(AVG(total_hours)/24,1) averageDays,COUNT(DISTINCT routing_number) documents FROM (SELECT segments.routing_number,segments.from_office name,SUM(segments.hours) total_hours FROM (${segments}) segments JOIN scoped d ON d.routing_number=segments.routing_number WHERE d.status LIKE 'Completed%' AND DATE_FORMAT(CONVERT_TZ(d.updated_at,'+00:00','+08:00'),'%Y-%m')=DATE_FORMAT(UTC_TIMESTAMP()+INTERVAL 8 HOUR,'%Y-%m') AND segments.from_office IS NOT NULL AND segments.from_office<>'' GROUP BY segments.routing_number,segments.from_office) totals GROUP BY name HAVING documents>=2 ORDER BY averageDays ASC LIMIT 1`,
      ),
    ]);
    return { users, offices, officeTimes, fastestUsers, fastestOffice: fastestOffice[0] || null };
  }
}
