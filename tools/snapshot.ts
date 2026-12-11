import type { Connection, RowDataPacket } from 'mysql2/promise';
import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { identifier, root } from './environment';
export interface TableSnapshot {
  name: string;
  ddl: string;
  columns: string[];
  rows: Record<string, unknown>[];
  sha256: string;
  rowHashes: string[];
}
export interface Snapshot {
  capturedAt: string;
  database: string;
  tables: TableSnapshot[];
}
export const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
export async function capture(
  connection: Connection,
  database: string,
  manageTransaction = true,
): Promise<Snapshot> {
  await connection.query("SET time_zone = '+00:00'");
  if (manageTransaction) {
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
  }
  try {
    const [tables] = await connection.query<RowDataPacket[]>(
      "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME",
      [database],
    );
    const snapshot: Snapshot = { capturedAt: new Date().toISOString(), database, tables: [] };
    for (const { TABLE_NAME: name } of tables) {
      const qualified = `${identifier(database)}.${identifier(name)}`;
      const [ddl] = await connection.query<RowDataPacket[]>(`SHOW CREATE TABLE ${qualified}`);
      const [columns] = await connection.query<RowDataPacket[]>(`SHOW COLUMNS FROM ${qualified}`);
      const names = columns.map((column) => String(column.Field));
      const [rows] = await connection.query<RowDataPacket[]>(`SELECT * FROM ${qualified}`);
      const rowHashes = rows.map((row) => digest(names.map((column) => row[column]))).sort();
      snapshot.tables.push({
        name,
        ddl: ddl[0]['Create Table'],
        columns: names,
        rows,
        rowHashes,
        sha256: digest(rowHashes),
      });
    }
    if (manageTransaction) await connection.commit();
    return snapshot;
  } catch (error) {
    if (manageTransaction) await connection.rollback();
    throw error;
  }
}
function key(): Buffer {
  const value = Buffer.from(process.env.BACKUP_KEY || '', 'hex');
  if (value.length !== 32) throw new Error('BACKUP_KEY must be a 32-byte hexadecimal key.');
  return value;
}
export async function saveEncrypted(snapshot: Snapshot, name: string): Promise<string> {
  const folder = resolve(root, '.data/backups');
  await mkdir(folder, { recursive: true });
  const nonce = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key(), nonce);
  const content = Buffer.concat([
    cipher.update(gzipSync(JSON.stringify(snapshot))),
    cipher.final(),
  ]);
  const path = resolve(folder, name + '.aes');
  await writeFile(
    path,
    Buffer.concat([Buffer.from('PERPIDRS1'), nonce, cipher.getAuthTag(), content]),
    { flag: 'wx', mode: 0o600 },
  );
  return path;
}
export async function loadEncrypted(path: string): Promise<Snapshot> {
  const value = await readFile(path);
  if (value.subarray(0, 9).toString() !== 'PERPIDRS1') throw new Error('Invalid backup');
  const decipher = createDecipheriv('aes-256-gcm', key(), value.subarray(9, 21));
  decipher.setAuthTag(value.subarray(21, 37));
  return JSON.parse(
    gunzipSync(Buffer.concat([decipher.update(value.subarray(37)), decipher.final()])).toString(),
  );
}
export function reconcile(source: Snapshot, target: Snapshot) {
  const differences: string[] = [];
  for (const table of source.tables) {
    const other = target.tables.find((item) => item.name === table.name);
    if (
      !other ||
      table.sha256 !== other.sha256 ||
      table.rows.length !== other.rows.length ||
      table.ddl !== other.ddl
    )
      differences.push(table.name);
  }
  for (const table of target.tables)
    if (!source.tables.some((item) => item.name === table.name)) differences.push(table.name);
  return {
    verified: differences.length === 0,
    capturedAt: source.capturedAt,
    tables: source.tables.map((table) => ({
      name: table.name,
      rows: table.rows.length,
      sha256: table.sha256,
    })),
    differences,
  };
}
