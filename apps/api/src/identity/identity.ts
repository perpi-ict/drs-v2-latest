import {
  Injectable,
  Inject,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
  HttpException,
} from '@nestjs/common';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { compare, hash } from 'bcrypt';
import type { Request, Response } from 'express';
import type { User } from '@perpi/contracts';
import { Database, platformTable } from '../database/database';
import { Audit } from '../audit/audit';
import { mapUser } from '../documents/domain';
import { config } from '../config';
import { isTrustedOrigin } from './origin';
export interface AuthRequest extends Request {
  user: User;
  csrf: string;
  sessionHash: string;
}
export const tokenHash = (value: string) => createHash('sha256').update(value).digest('hex');
const constantEqual = (left: string, right: string) =>
  left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));
export async function verifyLegacyPassword(password: string, encoded: string) {
  return compare(password, encoded.startsWith('$2y$') ? '$2b$' + encoded.slice(4) : encoded);
}
export const passwordHash = (password: string) => hash(password, 12);
@Injectable()
export class Identity {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Audit) private readonly audit: Audit,
  ) {}
  async login(username: string, password: string, ip: string, response: Response) {
    const keys = [username.toLowerCase(), ip + ':' + username.toLowerCase()].map((value) =>
      createHmac('sha256', config.sessionSecret).update(value).digest('hex'),
    );
    await this.db.transaction(async (runner) => {
      for (const key of keys) {
        await runner.query(
          `INSERT INTO ${platformTable('login_attempts')} (attempt_key,attempts,last_attempt) VALUES (?,1,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE attempts=IF(last_attempt < UTC_TIMESTAMP()-INTERVAL 15 MINUTE,1,attempts+1),last_attempt=UTC_TIMESTAMP()`,
          [key],
        );
        const [row] = await runner.query(
          `SELECT attempts FROM ${platformTable('login_attempts')} WHERE attempt_key=? FOR UPDATE`,
          [key],
        );
        if (row.attempts > 10) throw new HttpException('Too many attempts. Try again later.', 429);
      }
    });
    const [row] = await this.db.query('SELECT * FROM users WHERE username=? LIMIT 1', [username]);
    const valid = await verifyLegacyPassword(
      password,
      row?.password || '$2b$12$KIX3EKOMv/Qd1IuwXjXLOeEjDL1Qu9F.gxAiF4sHLc0lwRDcTXyqi',
    );
    if (!row || row.status === 'disabled' || !valid) {
      await this.audit.event(row?.id || null, 'login_failed', 'identity');
      throw new UnauthorizedException('Invalid username or password.');
    }
    const token = randomBytes(32).toString('hex'),
      csrf = randomBytes(32).toString('hex');
    await this.db.transaction(async (runner) => {
      await runner.query(
        `DELETE FROM ${platformTable('sessions')} WHERE expires_at < UTC_TIMESTAMP()`,
      );
      await runner.query(
        `INSERT INTO ${platformTable('sessions')} (token_hash,user_id,csrf_token,expires_at,last_seen) VALUES (?,?,?,UTC_TIMESTAMP()+INTERVAL 8 HOUR,UTC_TIMESTAMP())`,
        [tokenHash(token), row.id, csrf],
      );
      for (const key of keys)
        await runner.query(`DELETE FROM ${platformTable('login_attempts')} WHERE attempt_key=?`, [
          key,
        ]);
      await this.audit.append(runner, row.id, 'login', 'identity', null, null);
    });
    response.cookie('perpi_session', token, {
      httpOnly: true,
      secure: config.production,
      sameSite: 'strict',
      path: '/',
      maxAge: 8 * 3600000,
    });
    return { user: mapUser(row), csrfToken: csrf };
  }
  async authenticate(req: AuthRequest) {
    const cookie = req.cookies?.perpi_session;
    if (typeof cookie !== 'string' || !/^[a-f0-9]{64}$/.test(cookie))
      throw new UnauthorizedException('Please sign in.');
    const [row] = await this.db.query(
      `SELECT u.*,s.csrf_token,s.token_hash FROM ${platformTable('sessions')} s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP() AND s.last_seen>UTC_TIMESTAMP()-INTERVAL 30 MINUTE`,
      [tokenHash(cookie)],
    );
    if (!row || row.status === 'disabled') throw new UnauthorizedException('Please sign in.');
    req.user = mapUser(row);
    req.csrf = row.csrf_token;
    req.sessionHash = row.token_hash;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const supplied = req.get('X-CSRF-Token') || '';
      if (
        !isTrustedOrigin(
          req.get('origin'),
          config.origin,
          config.production,
          config.developmentLanOrigin,
        ) ||
        !constantEqual(supplied, row.csrf_token)
      )
        throw new ForbiddenException('The form expired. Reload and try again.');
    }
    await this.db.query(
      `UPDATE ${platformTable('sessions')} SET last_seen=UTC_TIMESTAMP() WHERE token_hash=?`,
      [row.token_hash],
    );
  }
  async logout(req: AuthRequest, response: Response) {
    await this.db.query(`DELETE FROM ${platformTable('sessions')} WHERE token_hash=?`, [
      req.sessionHash,
    ]);
    response.clearCookie('perpi_session', { path: '/' });
    await this.audit.event(req.user.id, 'logout', 'identity');
    return { ok: true };
  }
}
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(Identity) private readonly identity: Identity) {}
  async canActivate(context: ExecutionContext) {
    await this.identity.authenticate(context.switchToHttp().getRequest());
    return true;
  }
}
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    if (context.switchToHttp().getRequest<AuthRequest>().user?.role !== 'superadmin')
      throw new ForbiddenException('Access denied.');
    return true;
  }
}
