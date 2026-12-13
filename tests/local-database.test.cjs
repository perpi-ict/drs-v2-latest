const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { main, isPortOpen, verifyInstance, claimStartup } = require('../tools/local-database.cjs');

function workspace(t, text = 'DB_HOST=127.0.0.1\nDB_PORT=33307\n') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'perpi-launcher-'));
  fs.writeFileSync(path.join(root, '.env'), text);
  t.after(() => {
    const tempRoot = fs.realpathSync(os.tmpdir()),
      testRoot = fs.realpathSync(root);
    if (
      !testRoot.startsWith(tempRoot + path.sep) ||
      !path.basename(testRoot).startsWith('perpi-launcher-')
    )
      throw new Error('Unsafe test cleanup path.');
    fs.rmSync(testRoot, { recursive: true, force: true });
  });
  return root;
}

test('starting again reuses the verified database without creating or changing files', async (t) => {
  const root = workspace(t),
    before = fs.readFileSync(path.join(root, '.env'));
  const messages = [];
  let verified = false;
  await main({
    root,
    isPortOpen: async () => true,
    verifyInstance: async (_values, directory) => {
      assert.equal(directory, path.join(root, '.data', 'mysql'));
      verified = true;
    },
    log: (message) => messages.push(message),
  });
  assert.equal(verified, true);
  assert.match(messages[0], /already running/);
  assert.deepEqual(fs.readFileSync(path.join(root, '.env')), before);
  assert.equal(fs.existsSync(path.join(root, '.data')), false);
});

test('an unrelated database on the port is rejected and its connection is closed', async () => {
  let closed = false;
  await assert.rejects(
    () =>
      verifyInstance({ DB_USER: 'app' }, 'C:/expected/mysql', async () => ({
        query: async () => [[{ port: 33307, dataDirectory: 'C:/other/mysql' }]],
        end: async () => {
          closed = true;
        },
      })),
    /different database/,
  );
  assert.equal(closed, true);
});

test('the expected data directory is recognized despite Windows casing and separators', async () => {
  await verifyInstance({ DB_USER: 'app' }, 'C:/PERPI/mysql', async () => ({
    query: async () => [[{ port: 33307, dataDirectory: 'c:\\perpi\\mysql\\' }]],
    end: async () => {},
  }));
});

test('failed authentication never initializes over an existing server', async (t) => {
  const root = workspace(t);
  await assert.rejects(
    () =>
      main({
        root,
        isPortOpen: async () => true,
        verifyInstance: async () => {
          throw new Error('Authentication failed');
        },
      }),
    /Authentication failed/,
  );
  assert.equal(fs.existsSync(path.join(root, '.data')), false);
});

test('remote configuration is left unchanged', async (t) => {
  const text = 'DB_HOST=records.example.invalid\nDB_PORT=3306\n',
    root = workspace(t, text);
  await assert.rejects(() => main({ root }), /remote database/);
  assert.equal(fs.readFileSync(path.join(root, '.env'), 'utf8'), text);
});

test('automatic startup skips a checkout without a configured local data directory', async (t) => {
  const root = workspace(t);
  await main({
    root,
    ensure: true,
    isPortOpen: async () => assert.fail('automatic startup should leave the database alone'),
  });
  assert.equal(fs.existsSync(path.join(root, '.data')), false);
});

test('automatic startup verifies the configured prepared database', async (t) => {
  const root = workspace(t, 'DB_HOST=127.0.0.1\nDB_PORT=33307\nLOCAL_DATABASE_DIR=prepared\n');
  const directory = path.join(root, 'prepared');
  fs.mkdirSync(path.join(directory, 'mysql'), { recursive: true });
  let verified = false;
  await main({
    root,
    ensure: true,
    isPortOpen: async () => true,
    verifyInstance: async (_values, actual) => {
      assert.equal(actual, directory);
      verified = true;
    },
    log: () => {},
  });
  assert.equal(verified, true);
});

test('automatic startup refuses to initialize an unprepared configured directory', async (t) => {
  const root = workspace(t, 'DB_HOST=127.0.0.1\nDB_PORT=33307\nLOCAL_DATABASE_DIR=missing\n');
  await assert.rejects(() => main({ root, ensure: true }), /existing MariaDB data directory/);
  assert.equal(fs.existsSync(path.join(root, 'missing')), false);
});

test('a second launcher cannot claim a live startup lock', (t) => {
  const root = workspace(t),
    lock = path.join(root, 'startup.lock');
  claimStartup(lock);
  assert.throws(() => claimStartup(lock), /already starting/);
});

test('port probing detects an existing listener without starting a server process', async () => {
  const server = net.createServer((socket) => socket.end());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    assert.equal(await isPortOpen('127.0.0.1', port), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  assert.equal(await isPortOpen('127.0.0.1', port), false);
});
