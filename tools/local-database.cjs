const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');

const port = 33307;
const normalizeDirectory = (directory) =>
  path
    .resolve(directory.replaceAll('\\', '/'))
    .replaceAll('\\', '/')
    .replace(/\/+$/, '')
    .toLowerCase();

function isPortOpen(host, targetPort) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port: targetPort });
    socket.setTimeout(1500);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', (error) => {
      socket.destroy();
      if (error.code === 'ECONNREFUSED') resolve(false);
      else reject(error);
    });
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error('Database port check timed out. No second database was started.'));
    });
  });
}

async function verifyInstance(values, directory, connect = mysql.createConnection) {
  const credentials = [
    { user: values.DB_USER, password: values.DB_PASSWORD || '' },
    { user: values.DB_ADMIN_USER || 'root', password: values.DB_ADMIN_PASSWORD || '' },
  ].filter((credential) => credential.user);
  let identity;
  for (const credential of credentials) {
    let connection;
    try {
      connection = await connect({ host: '127.0.0.1', port, ...credential, connectTimeout: 2000 });
      const [rows] = await connection.query('SELECT @@port AS port, @@datadir AS dataDirectory');
      identity = rows[0];
      break;
    } catch (error) {
      if (error.code !== 'ER_ACCESS_DENIED_ERROR') {
        throw new Error(
          'Port 33307 is occupied, but the database could not be verified. No files were changed.',
        );
      }
    } finally {
      await connection?.end();
    }
  }
  if (!identity) {
    throw new Error(
      'The database on port 33307 could not be authenticated. Check the local .env credentials.',
    );
  }
  if (
    Number(identity.port) !== port ||
    normalizeDirectory(identity.dataDirectory) !== normalizeDirectory(directory)
  ) {
    throw new Error('Port 33307 belongs to a different database instance. It was left untouched.');
  }
}

function claimStartup(lockPath) {
  try {
    const file = fs.openSync(lockPath, 'wx', 0o600);
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid }));
    fs.closeSync(file);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    let owner;
    try {
      owner = JSON.parse(fs.readFileSync(lockPath, 'utf8')).pid;
    } catch {
      throw new Error(
        'The local database startup lock could not be verified. No database was started.',
      );
    }
    if (!Number.isInteger(owner) || owner <= 0) throw new Error('Invalid database startup lock.');
    let active = true;
    try {
      process.kill(owner, 0);
    } catch (failure) {
      if (failure.code === 'ESRCH') active = false;
    }
    if (active)
      throw new Error('The local database is already starting. Wait a moment and try again.');
    // Only our stale launcher lock is removed; database files are never removed.
    fs.unlinkSync(lockPath);
    claimStartup(lockPath);
  }
}

async function main(options = {}) {
  const root = options.root || path.resolve(__dirname, '..');
  const envPath = path.join(root, '.env');
  let envText = fs.readFileSync(envPath, 'utf8');
  const values = dotenv.parse(envText);
  const directory = path.join(root, '.data', 'mysql');
  const log = options.log || console.log;
  const probe = options.isPortOpen || isPortOpen;
  const verify = options.verifyInstance || verifyInstance;
  if (!['127.0.0.1', 'localhost', '::1'].includes(values.DB_HOST || '127.0.0.1')) {
    throw new Error(
      'This launcher requires a local DB_HOST. The configured remote database was left untouched.',
    );
  }
  // Check before initialization or environment writes: an existing server owns its data files.
  if (await probe('127.0.0.1', port)) {
    await verify(values, directory);
    log('The isolated database is already running on 127.0.0.1:33307.');
    return;
  }
  fs.mkdirSync(path.join(root, '.data'), { recursive: true });
  const lockPath = path.join(root, '.data', 'local-database.lock');
  claimStartup(lockPath);
  const release = () => {
    try {
      const owner = JSON.parse(fs.readFileSync(lockPath, 'utf8')).pid;
      if (owner === process.pid) fs.unlinkSync(lockPath);
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('Could not release the database startup lock.');
    }
  };
  process.once('exit', release);
  try {
    // A server may have finished starting between the first probe and claiming the lock.
    if (await probe('127.0.0.1', port)) {
      await verify(values, directory);
      log('The isolated database is already running on 127.0.0.1:33307.');
      release();
      return;
    }
    const set = (key, value) => {
      const expression = new RegExp('^' + key + '=.*$', 'm');
      envText = expression.test(envText)
        ? envText.replace(expression, key + '=' + value)
        : envText + '\n' + key + '=' + value + '\n';
    };
    set('DB_PORT', String(port));
    const binary = process.env.MARIADB_BIN || 'C:\\xampp\\mysql\\bin';
    if (!fs.existsSync(path.join(directory, 'mysql'))) {
      const password = crypto.randomBytes(24).toString('hex');
      set('DB_ADMIN_PASSWORD', password);
      fs.mkdirSync(directory, { recursive: true });
      const result = spawnSync(
        path.join(binary, 'mysql_install_db.exe'),
        ['--datadir=' + directory, '--port=' + port, '--password=' + password],
        { encoding: 'utf8', windowsHide: true },
      );
      if (result.error || result.status !== 0)
        throw new Error(
          (result.stderr || 'Database initialization failed.').replaceAll(password, '[redacted]'),
        );
    }
    if (envText !== fs.readFileSync(envPath, 'utf8'))
      fs.writeFileSync(envPath, envText, { mode: 0o600 });
    log('Starting the isolated database on 127.0.0.1:33307. Source server unchanged.');
    const child = spawn(
      path.join(binary, 'mysqld.exe'),
      [
        '--no-defaults',
        '--basedir=' + path.resolve(binary, '..'),
        '--datadir=' + directory,
        '--port=' + port,
        '--bind-address=127.0.0.1',
        '--max-connections=40',
        '--innodb-buffer-pool-size=128M',
        '--skip-name-resolve',
        '--console',
      ],
      { stdio: 'inherit', windowsHide: true },
    );
    child.once('error', (error) => {
      console.error(error.message);
      process.exitCode = 1;
      release();
    });
    child.once('exit', (code) => {
      process.exitCode = code || 0;
      release();
    });
  } catch (error) {
    release();
    throw error;
  }
}

module.exports = { main, isPortOpen, verifyInstance, claimStartup };
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
