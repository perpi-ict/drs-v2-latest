import { Injectable, Inject } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import { Database, platformTable } from '../database/database';
@Injectable()
export class Audit {
  constructor(@Inject(Database) private readonly db: Database) {}
  async append(
    runner: { query(sql: string, params?: any[]): Promise<any> },
    actorId: number | null,
    action: string,
    resource: string,
    before: unknown,
    after: unknown,
  ) {
    await runner.query(
      `INSERT INTO ${platformTable('audit_events')} (actor_id,action,resource,before_value,after_value) VALUES (?,?,?,?,?)`,
      [
        actorId,
        action,
        resource,
        before == null ? null : JSON.stringify(before),
        after == null ? null : JSON.stringify(after),
      ],
    );
  }
  async event(actorId: number | null, action: string, resource: string) {
    await this.append(this.db, actorId, action, resource, null, null);
  }
}
