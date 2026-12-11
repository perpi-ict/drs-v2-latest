import { createConnection } from 'mysql2/promise';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname, sep } from 'node:path';
import { createDecipheriv, createHash } from 'node:crypto';
import { root, targetOptions, sourceName, identifier, assertSeparateTarget } from './environment';
import { loadEncrypted, capture, reconcile, Snapshot } from './snapshot';
export async function restoreEmpty(snapshot: Snapshot, destination: string) {
  identifier(destination);
  if (destination === sourceName) throw new Error('Recovery requires a NEW database name.');
  assertSeparateTarget();
  const db = await createConnection(targetOptions);
  try {
    const [existing]: any = await db.query(
      'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?',
      [destination],
    );
    if (existing.length) throw new Error('Recovery target exists. Refusing to overwrite.');
    await db.query(
      `CREATE DATABASE ${identifier(destination)} CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`,
    );
    await db.query(`USE ${identifier(destination)}`);
    await db.query("SET time_zone = '+00:00'");
    await db.query("SET SESSION sql_mode='NO_AUTO_VALUE_ON_ZERO'");
    await db.query('SET FOREIGN_KEY_CHECKS=0');
    for (const table of snapshot.tables) {
      await db.query(table.ddl);
      for (let offset = 0; offset < table.rows.length; offset += 100) {
        const batch = table.rows.slice(offset, offset + 100);
        await db.query(
          `INSERT INTO ${identifier(table.name)} (${table.columns.map(identifier).join(',')}) VALUES ${batch.map(() => `(${table.columns.map(() => '?').join(',')})`).join(',')}`,
          batch.flatMap((row) => table.columns.map((column) => row[column])),
        );
      }
    }
    await db.query('SET FOREIGN_KEY_CHECKS=1');
    const report = reconcile(snapshot, await capture(db, destination));
    if (!report.verified) throw new Error('Recovery reconciliation failed.');
    return report;
  } finally {
    await db.end();
  }
}
async function main() {
  const [backup, database, fileBackup] = process.argv.slice(2);
  if (!backup || !database)
    throw new Error('Usage: npm run data:restore -- <backup.aes> <new-database-name> [files.aes]');
  const report = await restoreEmpty(await loadEncrypted(resolve(backup)), database);
  let fileCount = 0;
  if (fileBackup) {
    const bytes = await readFile(resolve(fileBackup));
    if (bytes.subarray(0, 9).toString() !== 'PERPIFIL1') throw new Error('Invalid file backup');
    const cipher = createDecipheriv(
      'aes-256-gcm',
      Buffer.from(process.env.BACKUP_KEY!, 'hex'),
      bytes.subarray(9, 21),
    );
    cipher.setAuthTag(bytes.subarray(21, 37));
    const files = JSON.parse(
      Buffer.concat([cipher.update(bytes.subarray(37)), cipher.final()]).toString(),
    );
    const folder = resolve(root, '.data/restored-files', database);
    await mkdir(folder, { recursive: true });
    for (const file of files) {
      const destination = resolve(folder, file.path);
      if (!destination.startsWith(folder + sep)) throw new Error('Invalid backup file path.');
      const content = Buffer.from(file.bytes, 'base64');
      if (createHash('sha256').update(content).digest('hex') !== file.sha256)
        throw new Error('Restored file hash mismatch.');
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, content, { flag: 'wx', mode: 0o600 });
      fileCount++;
    }
  }
  console.log(JSON.stringify({ database, ...report, restoredFiles: fileCount }, null, 2));
}
if (process.argv[1]?.endsWith('restore.ts'))
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
