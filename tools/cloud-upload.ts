import { spawnSync } from 'node:child_process';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { root } from './environment';
async function main() {
  const [bucket, secret] = process.argv.slice(2);
  if (!bucket || !secret)
    throw new Error('Usage: npm run cloud:upload -- <FilesBucket> <BackupKeySecret>');
  const report = JSON.parse(await readFile(resolve(root, '.data/baseline-report.json'), 'utf8'));
  if (!report.verified) throw new Error('A verified source backup is required.');
  const keyPath = resolve(root, '.data/cloud-key.json');
  await writeFile(keyPath, JSON.stringify({ key: process.env.BACKUP_KEY }), { mode: 0o600 });
  function aws(args: string[]) {
    const result = spawnSync(
      'aws',
      [...args, '--region', process.env.AWS_REGION || 'ap-southeast-1', '--no-cli-pager'],
      { encoding: 'utf8', windowsHide: true },
    );
    if (result.status !== 0) throw new Error(result.stderr || 'AWS command failed.');
  }
  try {
    aws([
      'secretsmanager',
      'put-secret-value',
      '--secret-id',
      secret,
      '--secret-string',
      'file://' + keyPath,
    ]);
    aws([
      's3',
      'cp',
      report.backup,
      's3://' + bucket + '/migration/source.aes',
      '--sse',
      'aws:kms',
      '--only-show-errors',
    ]);
    console.log('Encrypted, verified source backup uploaded. No credentials were printed.');
  } finally {
    await unlink(keyPath);
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
