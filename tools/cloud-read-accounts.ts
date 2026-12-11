import { readFile, writeFile } from 'node:fs/promises';
import { createDecipheriv } from 'node:crypto';
import { resolve } from 'node:path';
import { root } from './environment';
async function main() {
  const path = process.argv[2];
  if (!path) throw new Error('Provide the downloaded demo-accounts.aes file.');
  const bytes = await readFile(path);
  if (bytes.subarray(0, 9).toString() !== 'PERPIUSR1')
    throw new Error('Invalid credential bundle.');
  const cipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(process.env.BACKUP_KEY!, 'hex'),
    bytes.subarray(9, 21),
  );
  cipher.setAuthTag(bytes.subarray(21, 37));
  const accounts = Buffer.concat([cipher.update(bytes.subarray(37)), cipher.final()]);
  await writeFile(resolve(root, '.data/cloud-demo-accounts.json'), accounts, {
    flag: 'wx',
    mode: 0o600,
  });
  console.log('Credentials saved to .data/cloud-demo-accounts.json.');
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
