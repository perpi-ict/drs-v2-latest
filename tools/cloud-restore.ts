import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { createConnection } from 'mysql2/promise';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { identifier, root, targetName, targetOptions, assertSeparateTarget } from './environment';
import { loadEncrypted, capture, reconcile } from './snapshot';
async function main() {
  assertSeparateTarget();
  if (!process.env.MIGRATION_BUCKET) throw new Error('MIGRATION_BUCKET is required.');
  const s3 = new S3Client({ region: process.env.AWS_REGION || 'ap-southeast-1' }),
    response = await s3.send(
      new GetObjectCommand({ Bucket: process.env.MIGRATION_BUCKET, Key: 'migration/source.aes' }),
    );
  await mkdir(resolve(root, '.data'), { recursive: true });
  const path = resolve(root, '.data/cloud-source.aes');
  await writeFile(path, Buffer.from(await response.Body!.transformToByteArray()), { mode: 0o600 });
  const source = await loadEncrypted(path),
    db = await createConnection(targetOptions);
  try {
    const [existing]: any = await db.query(
      'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?',
      [targetName],
    );
    if (existing.length) throw new Error('Target exists; refusing to overwrite cloud records.');
    await db.query(
      `CREATE DATABASE ${identifier(targetName)} CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`,
    );
    await db.query(`USE ${identifier(targetName)}`);
    await db.query("SET time_zone = '+00:00'");
    await db.query("SET SESSION sql_mode='NO_AUTO_VALUE_ON_ZERO'");
    await db.query('SET FOREIGN_KEY_CHECKS=0');
    for (const table of source.tables) {
      await db.query(table.ddl);
      for (let start = 0; start < table.rows.length; start += 100) {
        const batch = table.rows.slice(start, start + 100);
        await db.query(
          `INSERT INTO ${identifier(table.name)} (${table.columns.map(identifier).join(',')}) VALUES ${batch.map(() => `(${table.columns.map(() => '?').join(',')})`).join(',')}`,
          batch.flatMap((row) => table.columns.map((column) => row[column])),
        );
      }
    }
    await db.query('SET FOREIGN_KEY_CHECKS=1');
    const report = reconcile(source, await capture(db, targetName));
    console.log(JSON.stringify(report));
    if (!report.verified) throw new Error('Cloud data reconciliation failed.');
  } finally {
    await db.end();
  }
  // Separate, versioned platform migration and restricted runtime grants.
  const migrated = spawnSync(process.execPath, ['--import', 'tsx', 'tools/migrate-platform.ts'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (migrated.status !== 0) throw new Error(migrated.stderr || migrated.stdout);
  console.log(migrated.stdout);
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
