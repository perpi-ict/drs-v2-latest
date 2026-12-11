import { createConnection } from 'mysql2/promise';
import { resolve } from 'node:path';
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { createHash, createCipheriv, randomBytes } from 'node:crypto';
import { root, targetOptions, targetName, platformName, assertSeparateTarget } from './environment';
import { capture, saveEncrypted } from './snapshot';
async function main() {
  assertSeparateTarget();
  const db = await createConnection(targetOptions);
  try {
    await db.query("SET time_zone = '+00:00'");
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await db.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    const databaseSnapshots = [];
    for (const name of [targetName, platformName])
      databaseSnapshots.push(await capture(db, name, false));
    await db.commit();
    for (const snapshot of databaseSnapshots)
      console.log(await saveEncrypted(snapshot, snapshot.database + '-' + Date.now()));
    const filesRoot = resolve(root, process.env.PRIVATE_STORAGE || '.data/files'),
      files: any[] = [];
    async function walk(folder: string, relative = '') {
      for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
        if (entry.isSymbolicLink()) throw new Error('Symlink in private storage');
        if (entry.isDirectory())
          await walk(resolve(folder, entry.name), relative + entry.name + '/');
        else {
          const bytes = await readFile(resolve(folder, entry.name));
          files.push({
            path: relative + entry.name,
            sha256: createHash('sha256').update(bytes).digest('hex'),
            bytes: bytes.toString('base64'),
          });
        }
      }
    }
    if (process.env.STORAGE_DRIVER === 's3')
      throw new Error(
        'Use S3 versioning and the infrastructure backup policy for S3 files; local-file bundle is not applicable.',
      );
    await walk(filesRoot);
    const nonce = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', Buffer.from(process.env.BACKUP_KEY!, 'hex'), nonce),
      body = Buffer.concat([cipher.update(JSON.stringify(files)), cipher.final()]);
    await mkdir(resolve(root, '.data/backups'), { recursive: true });
    const path = resolve(root, '.data/backups/files-' + Date.now() + '.aes');
    await writeFile(
      path,
      Buffer.concat([Buffer.from('PERPIFIL1'), nonce, cipher.getAuthTag(), body]),
      { flag: 'wx', mode: 0o600 },
    );
    console.log(path);
  } finally {
    await db.end();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
