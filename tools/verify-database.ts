import { createConnection } from 'mysql2/promise';
import {
  sourceOptions,
  targetOptions,
  sourceName,
  targetName,
  assertSeparateTarget,
} from './environment';
import { capture, reconcile } from './snapshot';
async function main() {
  assertSeparateTarget();
  const source = await createConnection(sourceOptions),
    target = await createConnection(targetOptions);
  try {
    const report = reconcile(await capture(source, sourceName), await capture(target, targetName));
    console.log(JSON.stringify(report, null, 2));
    if (!report.verified) process.exitCode = 1;
  } finally {
    await source.end();
    await target.end();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
