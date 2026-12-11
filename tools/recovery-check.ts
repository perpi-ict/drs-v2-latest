import { readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { root } from './environment';
async function main() {
  const run = (args: string[]) => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', ...args], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (result.status !== 0)
      throw new Error(result.stderr || result.stdout || 'Recovery check failed.');
    return result.stdout;
  };
  const backupOutput = run(['tools/backup.ts']);
  const paths = backupOutput
    .trim()
    .split(/\r?\n/)
    .filter((value) => value.endsWith('.aes'));
  if (paths.length !== 3) throw new Error('Expected records, platform, and files backups.');
  const suffix = Date.now(),
    records = JSON.parse(run(['tools/restore.ts', paths[0], 'drs_recovery_' + suffix, paths[2]])),
    platform = JSON.parse(run(['tools/restore.ts', paths[1], 'drs_platform_recovery_' + suffix]));
  const report = {
    verified: records.verified && platform.verified,
    checkedAt: new Date().toISOString(),
    records,
    platform,
  };
  await writeFile(resolve(root, '.data/recovery-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
