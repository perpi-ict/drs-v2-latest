import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { PDFDocument } from 'pdf-lib';
import { canAccess, mapDocument, parseStatus } from '../apps/api/src/documents/domain';
import { verifyLegacyPassword } from '../apps/api/src/identity/identity';
import { isTrustedOrigin } from '../apps/api/src/identity/origin';
import { validatePdf } from '../apps/api/src/signing/files';
import type { User } from '@perpi/contracts';
const afd = 'Administrative and Finance Division',
  oed = 'Office of the Executive Director';
const user: User = {
  id: 1,
  username: 'test',
  fullName: 'Test User',
  role: 'user',
  office: afd,
  allowedOffices: [],
  allowedDocTypes: [],
  status: 'active',
  email: null,
};
const row = {
  initiated_by: 'Other Sender',
  from_office: afd,
  to_office: oed,
  is_private: 0,
  cc_offices: '[]',
  attn_users: '[]',
  status: 'Pending',
  doc_type: 'Memorandum',
};

test('local sign-in and form requests accept both documented loopback addresses', () => {
  for (const expected of ['http://localhost:5173', 'http://127.0.0.1:5173']) {
    for (const supplied of ['http://localhost:5173', 'http://127.0.0.1:5173']) {
      assert.equal(isTrustedOrigin(supplied, expected, false), true);
    }
  }
});

test('production and nonlocal origins require the exact configured origin', () => {
  assert.equal(isTrustedOrigin('http://localhost:5173', 'http://127.0.0.1:5173', true), false);
  assert.equal(isTrustedOrigin('http://localhost:5173', 'https://drs.example.gov', false), false);
  assert.equal(isTrustedOrigin('https://drs.example.gov', 'https://drs.example.gov', true), true);
  assert.equal(
    isTrustedOrigin('https://other.example.gov', 'https://drs.example.gov', true),
    false,
  );
});

test('local origin aliases reject foreign sites, ports, schemes and malformed origins', () => {
  for (const origin of [
    undefined,
    '',
    'null',
    'http://localhost:5174',
    'https://localhost:5173',
    'http://localhost.attacker.example:5173',
    'http://127.0.0.2:5173',
    'http://user@127.0.0.1:5173',
    'http://127.0.0.1:5173/path',
    'http://127.0.0.1:5173/',
  ]) {
    assert.equal(isTrustedOrigin(origin, 'http://localhost:5173', false), false, origin);
  }
});
test('development can accept one configured LAN origin alongside the loopback URLs', () => {
  const local = 'http://localhost:5173';
  const lan = 'http://192.168.1.20:5173';
  assert.equal(isTrustedOrigin(lan, local, false, lan), true);
  assert.equal(isTrustedOrigin(lan, local, false), false);
  assert.equal(isTrustedOrigin('http://127.0.0.1:5173', local, false, lan), true);
  assert.equal(isTrustedOrigin('http://192.168.1.21:5173', local, false, lan), false);
  assert.equal(isTrustedOrigin('http://192.168.1.20:5174', local, false, lan), false);
  assert.equal(isTrustedOrigin(lan, 'https://drs.example.gov', true, lan), false);
});
test('historical status projections preserve truncated office suffixes and routing targets', () => {
  assert.deepEqual(parseStatus('Completed - Technical Advisory and Extension Divis'), {
    status: 'Completed',
    label: 'Completed - Technical Advisory and Extension Divis',
    office: 'Technical Advisory and Extension Division',
  });
  assert.equal(parseStatus('F-OED - AFD').office, oed);
  assert.equal(parseStatus('Forwarded to AFD').office, afd);
  assert.equal(parseStatus('R-RDPUD').status, 'Return to Sender');
  assert.equal(parseStatus('F-OEDX').office, null);
});
test('private routing does not leak to sender colleagues, CC or additional document-type grants', () => {
  const privateRow = {
    ...row,
    is_private: 1,
    recipient_type: 'person',
    specific_person: 'Recipient',
  };
  assert.equal(canAccess(user, privateRow, []), false);
  assert.equal(canAccess({ ...user, fullName: 'Recipient' }, privateRow, []), true);
  assert.equal(canAccess({ ...user, fullName: 'Other Sender' }, privateRow, []), true);
  assert.equal(canAccess({ ...user, allowedDocTypes: ['Memorandum'] }, privateRow, []), false);
  assert.equal(canAccess({ ...user, role: 'document_controller' }, privateRow, []), true);
  assert.equal(
    canAccess({ ...user, status: 'disabled', role: 'superadmin' }, privateRow, []),
    false,
  );
});
test('CC, ATTN and historical forward grants use exact office tokens', () => {
  const other = { ...row, from_office: oed, to_office: oed };
  assert.equal(canAccess(user, other, []), false);
  assert.equal(canAccess(user, { ...other, cc_offices: JSON.stringify([afd]) }, []), true);
  assert.equal(canAccess(user, other, [{ status: 'Forwarded to AFD' }]), true);
  assert.equal(canAccess(user, other, [{ status: 'Forwarded to AFDO' }]), false);
  assert.equal(canAccess(user, { ...other, attn_users: JSON.stringify(['Test User']) }, []), true);
});
test('completed variants use frozen calendar-day duration without rewriting raw values', () => {
  const value = {
    ...row,
    id: 1,
    routing_number: 'PERPI-L-123456',
    created_at: '2026-11-01 15:59:00',
    updated_at: '2026-11-01 16:01:00',
    status: 'Completed - AFD',
  };
  const result = mapDocument(value, new Date('2026-12-07T00:00:00Z'));
  assert.equal(result.daysPending, 1);
  assert.equal(result.rawStatus, 'Completed - AFD');
});
test('actual PHP bcrypt fixtures, including Unicode, authenticate without changing stored hashes', async () => {
  for (const password of ['Showcase-Password-123', 'Pässwörd-ñ-漢字']) {
    const code = "echo password_hash('" + password + "', PASSWORD_BCRYPT);";
    const result = spawnSync(process.env.PHP_BIN || 'C:\\xampp\\php\\php.exe', ['-r', code], {
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(result.status, 0, result.stderr);
    const encoded = result.stdout.trim();
    assert.match(encoded, /^\$2y\$/);
    assert.equal(await verifyLegacyPassword(password, encoded), true);
    assert.equal(await verifyLegacyPassword('incorrect', encoded), false);
  }
});
test('PDF validator rejects arbitrary bytes and allows a genuine generated PDF', async () => {
  await assert.rejects(() => validatePdf(Buffer.from('not a pdf')));
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await validatePdf(Buffer.from(await pdf.save()));
});
