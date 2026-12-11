import { createConnection } from 'mysql2/promise';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  root,
  sourceOptions,
  sourceName,
  targetOptions,
  targetName,
  assertSeparateTarget,
} from './environment';
import { loadEncrypted, capture, reconcile } from './snapshot';
async function main() {
  assertSeparateTarget();
  const baseline = JSON.parse(await readFile(resolve(root, '.data/baseline-report.json'), 'utf8')),
    original = await loadEncrypted(baseline.backup),
    source = process.argv.includes('--offline-source')
      ? null
      : await createConnection(sourceOptions),
    target = await createConnection(targetOptions);
  try {
    const sourceReport = source ? reconcile(original, await capture(source, sourceName)) : null,
      current = await capture(target, targetName),
      tables = original.tables.map((table) => {
        const restored = current.tables.find((value) => value.name === table.name);
        const counts = new Map<string, number>();
        for (const value of restored?.rowHashes || [])
          counts.set(value, (counts.get(value) || 0) + 1);
        let preserved = 0;
        for (const value of table.rowHashes)
          if ((counts.get(value) || 0) > 0) {
            preserved++;
            counts.set(value, counts.get(value)! - 1);
          }
        const normalize = (ddl: string) => ddl.replace(/AUTO_INCREMENT=\d+\s*/g, '');
        return {
          name: table.name,
          originalRows: table.rows.length,
          preservedRows: preserved,
          schemaUnchanged: !!restored && normalize(table.ddl) === normalize(restored.ddl),
        };
      });
    const report = {
      verified:
        (sourceReport === null || sourceReport.verified) &&
        tables.every(
          (table) => table.originalRows === table.preservedRows && table.schemaUnchanged,
        ),
      sourceUnchanged: sourceReport?.verified ?? null,
      verificationScope: source ? 'live_source_and_retained_baseline' : 'retained_baseline_only',
      checkedAt: new Date().toISOString(),
      tables,
    };
    await writeFile(
      resolve(root, '.data/preservation-report.json'),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report, null, 2));
    if (!report.verified) process.exitCode = 1;
  } finally {
    await source?.end();
    await target.end();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
