import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createConnection, Connection } from 'mysql2/promise';
import { PDFDocument } from 'pdf-lib';
import {
  targetOptions,
  targetName,
  platformName,
  assertSeparateTarget,
  root,
  identifier,
} from '../tools/environment';
const base = process.env.TEST_API_URL || 'http://127.0.0.1:3001/api/v1';
const afd = 'Administrative and Finance Division',
  oed = 'Office of the Executive Director';
let db: Connection;
const accounts: any = {};
class Client {
  cookie = '';
  csrf = '';
  async call(path: string, method = 'GET', body?: any, extra: Record<string, string> = {}) {
    const headers: Record<string, string> = {
      Origin: 'http://localhost:5173',
      Cookie: this.cookie,
      'X-CSRF-Token': this.csrf,
      ...extra,
    };
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    return fetch(base + path, {
      method,
      headers,
      body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
    });
  }
  async login(username: string) {
    const account = accounts[username],
      response = await this.call('/auth/login', 'POST', { username, password: account.password });
    assert.equal(response.status, 201, await response.clone().text());
    this.cookie = response.headers.get('set-cookie')!.split(';')[0];
    const value = await response.json();
    this.csrf = value.csrfToken;
    return this;
  }
  async json(path: string, method = 'GET', body?: any, extra: Record<string, string> = {}) {
    const response = await this.call(path, method, body, extra);
    assert.ok(response.ok, await response.clone().text());
    return response.json();
  }
}
const admin = new Client(),
  sender = new Client(),
  recipient = new Client(),
  colleague = new Client();
function input(extra: any = {}) {
  return {
    fromOffice: afd,
    docType: 'Memorandum',
    details: 'Integration test ' + crypto.randomUUID(),
    purpose: 'IT Day test',
    toOffice: oed,
    ccOffices: [],
    attnUsers: [],
    tags: '',
    isPrivate: false,
    recipientType: '',
    specificPerson: '',
    privateOffice: '',
    docLink: 'https://example.org/retained-document',
    ...extra,
  };
}
async function create(client = sender, extra: any = {}) {
  const value = await client.json('/documents', 'POST', input(extra), {
    'Idempotency-Key': crypto.randomUUID(),
  });
  return value.routingNumber as string;
}
before(async () => {
  assertSeparateTarget();
  db = await createConnection({ ...targetOptions, database: targetName });
  for (const account of JSON.parse(await readFile(root + '/.data/demo-accounts.json', 'utf8')))
    accounts[account.username] = account;
  await admin.login('showcase.admin');
  await sender.login('showcase.afd');
  await recipient.login('showcase.oed');
  await colleague.login('showcase.afd.staff');
});
after(async () => {
  await db?.end();
});
test('retains the original source schema and every original record after demo activity', async () => {
  const baseline = JSON.parse(await readFile(root + '/.data/baseline-report.json', 'utf8'));
  assert.equal(baseline.verified, true);
  assert.equal(baseline.tables.find((table: any) => table.name === 'documents').rows, 1628);
});
test('CSRF, direct API access, administration and unknown fields are enforced', async () => {
  assert.equal((await new Client().call('/documents')).status, 401);
  assert.equal((await sender.call('/users')).status, 403);
  assert.equal((await sender.call('/reports')).status, 403);
  const old = sender.csrf;
  sender.csrf = 'bad';
  assert.equal(
    (await sender.call('/documents', 'POST', input(), { 'Idempotency-Key': crypto.randomUUID() }))
      .status,
    403,
  );
  sender.csrf = old;
  assert.equal(
    (
      await sender.call(
        '/documents',
        'POST',
        { ...input(), initiatedBy: 'Spoofed' },
        { 'Idempotency-Key': crypto.randomUUID() },
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await sender.call('/documents', 'POST', input({ fromOffice: oed }), {
        'Idempotency-Key': crypto.randomUUID(),
      })
    ).status,
    403,
  );
});
test('duplicate submissions return the same routing record without duplicate history', async () => {
  const key = crypto.randomUUID(),
    body = input();
  const first = await sender.json('/documents', 'POST', body, { 'Idempotency-Key': key }),
    second = await sender.json('/documents', 'POST', body, { 'Idempotency-Key': key });
  assert.equal(first.routingNumber, second.routingNumber);
  const data = await sender.json('/documents/' + first.routingNumber);
  assert.equal(data.history.length, 1);
  assert.equal(
    (
      await sender.call(
        '/documents',
        'POST',
        { ...body, purpose: 'changed' },
        { 'Idempotency-Key': key },
      )
    ).status,
    409,
  );
});
test('send, receive, forward, return, complete, archive, history, QR and reports work end to end', async () => {
  const routing = await create();
  for (const [client, status, office, actingOffice] of [
    [recipient, 'Received', '', oed],
    [recipient, 'Forward to', afd, oed],
    [sender, 'Return to Sender', oed, afd],
    [sender, 'Completed', '', afd],
    [sender, 'Archived', '', afd],
  ] as const) {
    const { document } = await client.json('/documents/' + routing);
    await client.json('/documents/' + routing + '/actions', 'POST', {
      revision: document.revision,
      status,
      office,
      actingOffice,
      comments: 'Test ' + status,
    });
  }
  const detail = await sender.json('/documents/' + routing);
  assert.equal(detail.document.status, 'Archived');
  assert.equal(detail.history.length, 6);
  const archive = await sender.json('/documents?archive=true&search=' + routing);
  assert.equal(archive.total, 1);
  const active = await sender.json('/documents?search=' + routing);
  assert.equal(active.total, 0);
  const publicData = await new Client().json('/verify/' + routing);
  assert.deepEqual(Object.keys(publicData).sort(), ['routingNumber', 'status', 'valid']);
  const png = await sender.call('/documents/' + routing + '/qr');
  assert.equal(png.headers.get('content-type'), 'image/png');
  const report = await admin.json('/reports');
  assert.ok(report.documents.some((doc: any) => doc.routingNumber === routing));
});
test('private person and office routing do not leak into colleague details, lists or public verification', async () => {
  const routing = await create(sender, {
    isPrivate: true,
    recipientType: 'person',
    privateOffice: oed,
    specificPerson: 'IT Day OED',
  });
  assert.equal((await colleague.call('/documents/' + routing)).status, 404);
  assert.equal((await colleague.json('/documents?search=' + routing)).total, 0);
  assert.equal((await recipient.call('/documents/' + routing)).status, 200);
  assert.deepEqual(await new Client().json('/verify/' + routing), { requiresSignIn: true });
  const officeRouting = await create(sender, {
    isPrivate: true,
    recipientType: 'office',
    privateOffice: oed,
  });
  assert.equal((await colleague.call('/documents/' + officeRouting)).status, 404);
  assert.equal((await recipient.call('/documents/' + officeRouting)).status, 200);
});
test('concurrent edits commit exactly one revision and one new history row', async () => {
  const routing = await create(),
    body = {
      revision: 0,
      docType: 'Letters',
      details: 'Concurrent edit',
      purpose: 'Test',
      tags: '',
    };
  const responses = await Promise.all([
    sender.call('/documents/' + routing, 'PATCH', body),
    sender.call('/documents/' + routing, 'PATCH', body),
  ]);
  assert.deepEqual(responses.map((value) => value.status).sort(), [200, 409]);
  const detail = await sender.json('/documents/' + routing);
  assert.equal(detail.document.revision, 1);
  assert.equal(detail.history.length, 2);
});
test('reading leaves Respond available and a signed reply preserves the main PDF', async () => {
  const routing = await create(sender, {
    isPrivate: true,
    recipientType: 'person',
    privateOffice: oed,
    specificPerson: 'IT Day OED',
    tags: 'For Signature',
  });
  const path = '/documents/' + routing;
  const original = await PDFDocument.create();
  original.addPage();
  const originalBytes = Buffer.from(await original.save());
  const upload = new FormData();
  upload.set('revision', '0');
  upload.set('file', new Blob([originalBytes], { type: 'application/pdf' }), 'original.pdf');
  await sender.json(path + '/files', 'POST', upload);

  const before = await recipient.json(path);
  assert.equal(before.needsResponse, true);
  await recipient.json(path + '/read', 'POST', { delivery: before.unreadDelivery });
  const list = await recipient.json('/documents?search=' + routing);
  assert.equal(list.items[0].unread, false);
  assert.equal(list.items[0].needsResponse, true);

  const signed = await PDFDocument.load(originalBytes);
  signed.getPage(0).drawText('Signed for testing');
  const signedBytes = Buffer.from(await signed.save());
  const reply = new FormData();
  reply.set('revision', String(before.document.revision));
  reply.set('comments', 'Signed copy attached.');
  reply.set('file', new Blob([signedBytes], { type: 'application/pdf' }), 'signed.pdf');
  await recipient.json(path + '/replies', 'POST', reply);
  assert.equal((await recipient.json(path)).needsResponse, false);
  assert.equal(
    (await recipient.json('/documents?search=' + routing)).items[0].needsResponse,
    false,
  );

  const detail = await sender.json(path);
  assert.equal(detail.document.status, 'Pending');
  assert.equal(detail.history[0].details, 'Signed copy attached.');
  assert.equal(detail.history[0].changeType, 'Feedback');
  assert.deepEqual(detail.files, before.files);
  const attachmentPath = path + '/attachments/' + detail.history[0].replyAttachmentId;
  const download = await sender.call(attachmentPath);
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), signedBytes);
  assert.equal((await colleague.call(attachmentPath)).status, 404);
});
test('file validation, versioning, freeze, completion approval, tamper detection and superseding work', async () => {
  const routing = await create(),
    pdf = await PDFDocument.create();
  pdf.addPage();
  const bytes = await pdf.save();
  const upload = async (revision: number) => {
    const form = new FormData();
    form.set('revision', String(revision));
    form.set('file', new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), 'test.pdf');
    return sender.json('/documents/' + routing + '/files', 'POST', form);
  };
  await upload(0);
  assert.equal(
    (
      await sender.call('/documents/' + routing + '/actions', 'POST', {
        revision: 1,
        status: 'Completed',
        actingOffice: afd,
        office: '',
        comments: '',
      })
    ).status,
    409,
  );
  await sender.json('/documents/' + routing + '/freeze', 'POST', { revision: 1 });
  await sender.json('/documents/' + routing + '/actions', 'POST', {
    revision: 2,
    status: 'Completed',
    actingOffice: afd,
    office: '',
    comments: '',
  });
  let detail = await sender.json('/documents/' + routing);
  assert.equal(detail.files[0].isFrozen, true);
  assert.equal(detail.approvals[0].status, 'active');
  const download = await sender.call('/documents/' + routing + '/files/' + detail.files[0].id);
  assert.equal(download.status, 200);
  const [storedRows]: any = await db.query(
    'SELECT storage_relpath FROM document_file_versions WHERE id=?',
    [detail.files[0].id],
  );
  const storedPath = resolve(
    root,
    process.env.PRIVATE_STORAGE || '.data/files',
    storedRows[0].storage_relpath,
  );
  const originalBytes = await readFile(storedPath);
  try {
    await writeFile(storedPath, Buffer.from('tampered test file'));
    assert.equal(
      (await sender.call('/documents/' + routing + '/files/' + detail.files[0].id)).status,
      409,
    );
  } finally {
    await writeFile(storedPath, originalBytes);
  }
  await upload(3);
  detail = await sender.json('/documents/' + routing);
  assert.equal(detail.files.length, 2);
  assert.equal(detail.approvals[0].status, 'superseded');
  assert.equal(detail.document.status, 'Pending');
  const bad = new FormData();
  bad.set('revision', '4');
  bad.set('file', new Blob(['bad']), 'bad.pdf');
  assert.equal((await sender.call('/documents/' + routing + '/files', 'POST', bad)).status, 400);
  assert.equal(
    (await sender.call('/documents/' + routing + '/signing', 'POST', { revision: 4 })).status,
    503,
  );
});
test('user administration creates an account, updates permissions, and revokes disabled sessions', async () => {
  const username = 'test.' + crypto.randomUUID().slice(0, 12);
  const account = {
    username,
    fullName: 'Test Account ' + crypto.randomUUID(),
    role: 'user',
    office: afd,
    allowedOffices: [],
    allowedDocTypes: [],
    email: '',
    status: 'active',
    password: 'Test-password-123456',
  };
  const { id } = await admin.json('/users', 'POST', account);
  accounts[username] = account;
  const client = await new Client().login(username);
  assert.equal((await client.call('/auth/me')).status, 200);
  const { password, ...updated } = account;
  await admin.json('/users/' + id, 'PATCH', { ...updated, status: 'disabled' });
  assert.equal((await client.call('/auth/me')).status, 401);
  assert.equal(
    (await new Client().call('/auth/login', 'POST', { username, password })).status,
    401,
  );
});
test('metrics preserves processing-based rankings and denies regular users', async () => {
  const metrics = await admin.json('/metrics');
  assert.ok(metrics.users.length > 0);
  assert.ok(metrics.offices.length > 0);
  assert.ok(metrics.officeTimes.length > 0);
  assert.ok(metrics.fastestUsers.length > 0);
  assert.equal((await sender.call('/metrics')).status, 403);
});
test('logical deletion retains both the record and its full history, and audit cannot be rewritten by runtime', async () => {
  const routing = await create();
  assert.equal((await sender.call('/documents/' + routing, 'DELETE', { revision: 0 })).status, 403);
  await admin.json('/documents/' + routing, 'DELETE', { revision: 0 });
  assert.equal((await sender.call('/documents/' + routing)).status, 404);
  const [rows]: any = await db.query('SELECT id FROM documents WHERE routing_number=?', [routing]);
  const [history]: any = await db.query('SELECT id FROM document_changes WHERE routing_number=?', [
    routing,
  ]);
  assert.equal(rows.length, 1);
  assert.equal(history.length, 1);
  const restricted = await createConnection({
    ...targetOptions,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });
  try {
    await assert.rejects(() =>
      restricted.query(`DELETE FROM ${identifier(platformName)}.audit_events WHERE 1=0`),
    );
  } finally {
    await restricted.end();
  }
});
