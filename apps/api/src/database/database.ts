import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { config } from '../config';
export const platformTable = (table: string) => {
  if (!/^[a-z_]+$/.test(table)) throw new Error('Invalid table');
  return `\`${config.platform}\`.\`${table}\``;
};
@Injectable()
export class Database implements OnModuleDestroy {
  readonly source = new DataSource({
    type: 'mariadb',
    ...config.database,
    charset: 'utf8mb4',
    timezone: 'Z',
    synchronize: false,
    migrationsRun: false,
    dropSchema: false,
    logging: false,
    entities: [],
    extra: {
      dateStrings: true,
      supportBigNumbers: true,
      bigNumberStrings: true,
      connectionLimit: 8,
      multipleStatements: false,
    },
  });
  async initialize() {
    await this.source.initialize();
    const [version] = await this.query(
      `SELECT revision FROM ${platformTable('schema_version')} WHERE revision = 4`,
    );
    if (!version) throw new Error('Apply the platform migration before starting PERPI DRS.');
  }
  async query(sql: string, params: any[] = []): Promise<any[]> {
    const runner = this.source.createQueryRunner();
    await runner.connect();
    try {
      await runner.query("SET time_zone = '+00:00'");
      return await runner.query(sql, params);
    } finally {
      await runner.release();
    }
  }
  async transaction<T>(work: (runner: QueryRunner) => Promise<T>): Promise<T> {
    const runner = this.source.createQueryRunner();
    await runner.connect();
    try {
      await runner.query("SET time_zone = '+00:00'");
      await runner.startTransaction();
      const result = await work(runner);
      await runner.commitTransaction();
      return result;
    } catch (error) {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }
  async onModuleDestroy() {
    if (this.source.isInitialized) await this.source.destroy();
  }
}
