import { config } from 'dotenv';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
export const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
config({ path: resolve(root, '.env'), quiet: true });
export const identifier = (value: string) => {
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(value)) throw new Error('Invalid database identifier');
  return '`' + value + '`';
};
export const targetName = process.env.DB_NAME || 'perpi_drs_demo';
export const sourceName = process.env.SOURCE_DB_NAME || 'perphmzc_perpidts2';
export const platformName = process.env.PLATFORM_DB || 'perpi_drs_platform';
export const targetOptions = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_ADMIN_USER || 'root',
  password: process.env.DB_ADMIN_PASSWORD || '',
  dateStrings: true as const,
  timezone: 'Z',
  supportBigNumbers: true,
  bigNumberStrings: true,
  multipleStatements: false,
  ...(process.env.DB_TLS === 'true'
    ? { ssl: { ca: readFileSync(process.env.DB_SSL_CA_FILE || ''), rejectUnauthorized: true } }
    : {}),
};
export const sourceOptions = {
  host: process.env.SOURCE_DB_HOST || '127.0.0.1',
  port: Number(process.env.SOURCE_DB_PORT || 3306),
  user: process.env.SOURCE_DB_USER || 'root',
  password: process.env.SOURCE_DB_PASSWORD || '',
  database: sourceName,
  dateStrings: true as const,
  timezone: 'Z',
  supportBigNumbers: true,
  bigNumberStrings: true,
  multipleStatements: false,
};
export function assertSeparateTarget() {
  [sourceName, targetName, platformName].forEach(identifier);
  const loopback = (host: string) =>
    ['localhost', '127.0.0.1', '::1'].includes(host) ? 'localhost' : host.toLowerCase();
  if (
    loopback(targetOptions.host) === loopback(sourceOptions.host) &&
    targetOptions.port === sourceOptions.port &&
    (targetName === sourceName || platformName === sourceName)
  )
    throw new Error('Refusing to write to the protected source database.');
  if (platformName === targetName) throw new Error('Platform schema must be separate.');
}
