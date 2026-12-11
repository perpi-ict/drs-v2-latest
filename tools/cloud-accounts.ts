import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createCipheriv, randomBytes } from 'node:crypto';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { root } from './environment';
async function main() {
  if (!process.env.MIGRATION_BUCKET) throw new Error('MIGRATION_BUCKET is required.');
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'tools/demo-accounts.ts'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  const nonce = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', Buffer.from(process.env.BACKUP_KEY!, 'hex'), nonce);
  const encrypted = Buffer.concat([
    cipher.update(await readFile(resolve(root, '.data/demo-accounts.json'))),
    cipher.final(),
  ]);
  await new S3Client({ region: process.env.AWS_REGION }).send(
    new PutObjectCommand({
      Bucket: process.env.MIGRATION_BUCKET,
      Key: 'migration/demo-accounts.aes',
      Body: Buffer.concat([Buffer.from('PERPIUSR1'), nonce, cipher.getAuthTag(), encrypted]),
      ServerSideEncryption: 'aws:kms',
    }),
  );
  console.log(
    'Showcase accounts provisioned. Encrypted credentials saved in migration/demo-accounts.aes.',
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
