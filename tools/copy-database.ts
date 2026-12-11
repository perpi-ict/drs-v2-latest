import { createConnection } from 'mysql2/promise';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  root,
  sourceName,
  targetName,
  targetOptions,
  sourceOptions,
  identifier,
  assertSeparateTarget,
} from './environment';
import { capture, reconcile, saveEncrypted } from './snapshot';
async function main() {
  assertSeparateTarget();
  const source = await createConnection(sourceOptions),
    target = await createConnection(targetOptions);
  try {
    const [existing]: any = await target.query(
      'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?',
      [targetName],
    );
    if (existing.length)
      throw new Error(
        'Target database already exists. Refusing to replace or reset data. Choose a new DB_NAME.',
      );
    const original = await capture(source, sourceName);
    if (
      !original.tables.some((table) => table.name === 'documents') ||
      !original.tables.some((table) => table.name === 'users')
    )
      throw new Error('Source is not a DRS database.');
    const backup = await saveEncrypted(original, 'source-' + Date.now());
    await target.query(
      `CREATE DATABASE ${identifier(targetName)} CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`,
    );
    await target.query(`USE ${identifier(targetName)}`);
    await target.query("SET time_zone = '+00:00'");
    await target.query("SET SESSION sql_mode = 'NO_AUTO_VALUE_ON_ZERO'");
    await target.query('SET FOREIGN_KEY_CHECKS=0');
    try {
      for (const table of original.tables) {
        await target.query(table.ddl);
        for (let offset = 0; offset < table.rows.length; offset += 200) {
          const batch = table.rows.slice(offset, offset + 200),
            values = batch.flatMap((row) => table.columns.map((column) => row[column]));
          await target.query(
            `INSERT INTO ${identifier(table.name)} (${table.columns.map(identifier).join(',')}) VALUES ${batch.map(() => '(' + table.columns.map(() => '?').join(',') + ')').join(',')}`,
            values,
          );
        }
      }
    } finally {
      await target.query('SET FOREIGN_KEY_CHECKS=1');
    }
    const copied = await capture(target, targetName),
      report = reconcile(original, copied);
    await mkdir(resolve(root, '.data'), { recursive: true });
    await writeFile(
      resolve(root, '.data/baseline-report.json'),
      JSON.stringify(
        { ...report, backup, sourceDatabase: sourceName, targetDatabase: targetName },
        null,
        2,
      ),
      { mode: 0o600 },
    );
    console.log(JSON.stringify(report, null, 2));
    if (!report.verified) throw new Error('Reconciliation failed. Do not start the application.');
  } finally {
    await source.end();
    await target.end();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
