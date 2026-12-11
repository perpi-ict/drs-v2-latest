import { createConnection } from 'mysql2/promise';
import { randomBytes } from 'node:crypto';
import { hash } from 'bcrypt';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { root, targetOptions, targetName, identifier, assertSeparateTarget } from './environment';
async function main() {
  assertSeparateTarget();
  const path = resolve(root, '.data/demo-accounts.json');
  try {
    await readFile(path);
    console.log(
      'Showcase accounts already provisioned. Credentials remain in .data/demo-accounts.json.',
    );
    return;
  } catch (error: any) {
    if (error.code !== 'ENOENT') throw error;
  }
  const db = await createConnection({ ...targetOptions, database: targetName });
  const definitions = [
    ['showcase.admin', 'IT Day Administrator', 'superadmin', 'Office of the Executive Director'],
    ['showcase.afd', 'IT Day AFD', 'user', 'Administrative and Finance Division'],
    ['showcase.oed', 'IT Day OED', 'user', 'Office of the Executive Director'],
    ['showcase.controller', 'IT Day Document Controller', 'document_controller', ''],
    ['showcase.afd.staff', 'IT Day AFD Staff', 'user', 'Administrative and Finance Division'],
  ];
  const accounts = [];
  try {
    await db.beginTransaction();
    for (const [username, fullName, role, office] of definitions) {
      const password = randomBytes(18).toString('base64url'),
        encoded = (await hash(password, 12)).replace(/^\$2b\$/, '$2y$');
      await db.query(
        'INSERT INTO users (username,password,full_name,role,office,allowed_doc_types,allowed_offices,status) VALUES (?,?,?,?,?,?,?,?)',
        [username, encoded, fullName, role, office || null, '[]', '[]', 'active'],
      );
      accounts.push({ username, password, fullName, role, office });
    }
    await mkdir(resolve(root, '.data'), { recursive: true });
    await writeFile(path, JSON.stringify(accounts, null, 2), { flag: 'wx', mode: 0o600 });
    await db.commit();
    console.log(
      'Five showcase accounts created in the isolated copy. Credentials: .data/demo-accounts.json',
    );
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    await db.end();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
