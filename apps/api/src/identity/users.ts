import { Injectable, Inject, BadRequestException, ConflictException } from '@nestjs/common';
import type { User } from '@perpi/contracts';
import { Database, platformTable } from '../database/database';
import { Audit } from '../audit/audit';
import { mapUser } from '../documents/domain';
import { passwordHash } from './identity';
@Injectable()
export class Users {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Audit) private readonly audit: Audit,
  ) {}
  async list() {
    return (
      await this.db.query(
        'SELECT id,username,full_name,role,office,allowed_offices,allowed_doc_types,status,email FROM users ORDER BY full_name',
      )
    ).map(mapUser);
  }
  async save(actor: User, id: number | null, input: any) {
    if (input.role === 'user' && !input.office)
      throw new BadRequestException('Office is required.');
    if (!id && !input.password) throw new BadRequestException('Password is required.');
    if (input.password && Buffer.byteLength(input.password, 'utf8') > 72)
      throw new BadRequestException('Password must not exceed 72 UTF-8 bytes.');
    const encrypted = input.password ? await passwordHash(input.password) : null;
    return this.db.transaction(async (runner) => {
      const duplicates = await runner.query(
        'SELECT id FROM users WHERE (username=? OR full_name=?) AND id<>?',
        [input.username, input.fullName, id || 0],
      );
      if (duplicates.length)
        throw new ConflictException('Username or full name is already in use.');
      let before = null;
      if (id) {
        const [row] = await runner.query('SELECT * FROM users WHERE id=? FOR UPDATE', [id]);
        if (!row) throw new BadRequestException('User not found.');
        if (id === actor.id && (input.status === 'disabled' || input.role !== 'superadmin'))
          throw new BadRequestException('You cannot disable or demote your own account.');
        if (
          row.role === 'superadmin' &&
          (input.status === 'disabled' || input.role !== 'superadmin')
        ) {
          const admins = await runner.query(
            "SELECT id FROM users WHERE role='superadmin' AND status='active' FOR UPDATE",
          );
          if (admins.length < 2)
            throw new BadRequestException('Keep at least one active superadmin.');
        }
        const { password, ...safe } = row;
        before = safe;
        // Historical private recipients and initiated_by are names; renaming must not silently revoke or transfer access.
        if (input.fullName !== row.full_name) {
          const [{ n }] = await runner.query(
            'SELECT COUNT(*) n FROM documents WHERE initiated_by=? OR specific_person=?',
            [row.full_name, row.full_name],
          );
          if (Number(n) > 0)
            throw new ConflictException(
              'This name is linked to existing records. Keep the recorded full name.',
            );
        }
        await runner.query(
          'UPDATE users SET username=?,full_name=?,role=?,office=?,allowed_offices=?,allowed_doc_types=?,status=?,email=? WHERE id=?',
          [
            input.username,
            input.fullName,
            input.role,
            input.office || null,
            JSON.stringify(input.allowedOffices),
            JSON.stringify(input.allowedDocTypes),
            input.status,
            input.email || null,
            id,
          ],
        );
        if (encrypted)
          await runner.query('UPDATE users SET password=? WHERE id=?', [encrypted, id]);
        await runner.query(`DELETE FROM ${platformTable('sessions')} WHERE user_id=?`, [id]);
      } else {
        const result = await runner.query(
          'INSERT INTO users (username,password,full_name,role,office,allowed_offices,allowed_doc_types,status,email) VALUES (?,?,?,?,?,?,?,?,?)',
          [
            input.username,
            encrypted,
            input.fullName,
            input.role,
            input.office || null,
            JSON.stringify(input.allowedOffices),
            JSON.stringify(input.allowedDocTypes),
            input.status,
            input.email || null,
          ],
        );
        id = result.insertId;
      }
      const { password, ...safe } = input;
      await this.audit.append(
        runner,
        actor.id,
        before ? 'user_updated' : 'user_created',
        'user:' + id,
        before,
        { ...safe, passwordChanged: !!encrypted },
      );
      return { id };
    });
  }
}
