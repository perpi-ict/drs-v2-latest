import { config as dotenv } from 'dotenv';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
dotenv({ path: resolve(__dirname, '../../../.env'), quiet: true });
dotenv({ path: resolve(process.cwd(), '.env'), quiet: true });
const identifier = (name: string, value: string) => {
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(value)) throw new Error(`Invalid ${name}`);
  return value;
};
export const config = {
  production: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 3001),
  origin: process.env.APP_ORIGIN || 'http://localhost:5173',
  developmentLanOrigin:
    process.env.NODE_ENV === 'production' ? undefined : process.env.DEV_LAN_ORIGIN || undefined,
  database: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    username: process.env.DB_USER || 'perpi_drs_app',
    password: process.env.DB_PASSWORD || '',
    database: identifier('DB_NAME', process.env.DB_NAME || 'perpi_drs_demo'),
    ...(process.env.DB_TLS === 'true'
      ? { ssl: { ca: readFileSync(process.env.DB_SSL_CA_FILE || ''), rejectUnauthorized: true } }
      : {}),
  },
  platform: identifier('PLATFORM_DB', process.env.PLATFORM_DB || 'perpi_drs_platform'),
  sessionSecret: process.env.SESSION_SECRET || '',
  storage: resolve(__dirname, '../../../', process.env.PRIVATE_STORAGE || '.data/files'),
  storageDriver: process.env.STORAGE_DRIVER || 'local',
  bucket: process.env.S3_BUCKET || '',
  region: process.env.AWS_REGION || 'ap-southeast-1',
  documenso: {
    apiUrl: process.env.DOCUMENSO_API_URL || '',
    apiToken: process.env.DOCUMENSO_API_TOKEN || '',
    webhookSecret: process.env.DOCUMENSO_WEBHOOK_SECRET || '',
    publicUrl: process.env.DOCUMENSO_PUBLIC_URL || '',
  },
};
export function assertConfiguration() {
  if (config.sessionSecret.length < 32)
    throw new Error('Set SESSION_SECRET in .env to at least 32 random characters.');
  if (config.developmentLanOrigin) {
    const lan = URL.parse(config.developmentLanOrigin);
    if (
      !lan ||
      lan.origin !== config.developmentLanOrigin ||
      !['http:', 'https:'].includes(lan.protocol)
    )
      throw new Error('DEV_LAN_ORIGIN must be a URL origin without a trailing slash or path.');
  }
  const sourceHost = process.env.SOURCE_DB_HOST || '127.0.0.1';
  const hostKey = (host: string) =>
    ['localhost', '127.0.0.1', '::1'].includes(host) ? 'localhost' : host.toLowerCase();
  if (
    hostKey(config.database.host) === hostKey(sourceHost) &&
    config.database.port === Number(process.env.SOURCE_DB_PORT || 3306) &&
    config.database.database === (process.env.SOURCE_DB_NAME || 'perphmzc_perpidts2')
  )
    throw new Error(
      'Refusing to start against the protected source database. Restore an isolated copy.',
    );
  if (config.platform === config.database.database)
    throw new Error('Platform metadata requires a separate schema.');
  if (
    config.production &&
    (!config.origin.startsWith('https://') || config.database.username === 'root')
  )
    throw new Error('Production requires HTTPS and a restricted database account.');
  if (
    !['local', 's3'].includes(config.storageDriver) ||
    (config.storageDriver === 's3' && !config.bucket)
  )
    throw new Error('Invalid storage configuration.');
}
