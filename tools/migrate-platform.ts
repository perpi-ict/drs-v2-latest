import { createConnection } from 'mysql2/promise';
import {
  assertSeparateTarget,
  identifier,
  platformName,
  targetName,
  targetOptions,
} from './environment';
import { platformStatements } from './platform-schema';
async function main() {
  assertSeparateTarget();
  const connection = await createConnection(targetOptions);
  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS ${identifier(platformName)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    await connection.query(`USE ${identifier(platformName)}`);
    for (const sql of platformStatements) await connection.query(sql);
    const user = process.env.DB_USER || 'perpi_drs_app',
      password = process.env.DB_PASSWORD;
    if (!password || user === 'root')
      throw new Error('Set a separate DB_USER and generated DB_PASSWORD in .env.');
    for (const host of ['127.0.0.1', 'localhost', '%']) {
      // Provision a new runtime identity. No grants or schema changes on the source.
      await connection.query('CREATE USER IF NOT EXISTS ?@? IDENTIFIED BY ?', [
        user,
        host,
        password,
      ]);
      await connection.query(`GRANT SELECT, INSERT, UPDATE ON ${identifier(targetName)}.* TO ?@?`, [
        user,
        host,
      ]);
      for (const table of ['schema_version', 'audit_events'])
        await connection.query(
          `GRANT SELECT${table === 'audit_events' ? ', INSERT' : ''} ON ${identifier(platformName)}.${identifier(table)} TO ?@?`,
          [user, host],
        );
      for (const table of ['sessions', 'login_attempts', 'document_metadata', 'request_receipts'])
        await connection.query(
          `GRANT SELECT, INSERT, UPDATE, DELETE ON ${identifier(platformName)}.${identifier(table)} TO ?@?`,
          [user, host],
        );
      for (const table of ['document_deliveries', 'document_reads'])
        await connection.query(
          `GRANT SELECT, INSERT, UPDATE ON ${identifier(platformName)}.${identifier(table)} TO ?@?`,
          [user, host],
        );
      for (const table of ['document_attachments', 'document_completion_handling'])
        await connection.query(
          `GRANT SELECT, INSERT ON ${identifier(platformName)}.${identifier(table)} TO ?@?`,
          [user, host],
        );
    }
    console.log(
      'Platform migration applied. Legacy schema unchanged; restricted runtime grants provisioned.',
    );
  } finally {
    await connection.end();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
