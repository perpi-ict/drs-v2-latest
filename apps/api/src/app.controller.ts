import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  StreamableFile,
  NotFoundException,
  Inject,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import QRCode from 'qrcode';
import { AuthGuard, AdminGuard, AuthRequest, Identity } from './identity/identity';
import { Users } from './identity/users';
import { Documents } from './documents/documents';
import { Attachments } from './documents/attachments';
import { Reporting } from './reporting/reporting';
import { Adoption } from './reporting/adoption';
import { Metrics } from './reporting/metrics';
import { Files } from './signing/files';
import { fileLimits, UploadCapacity } from './signing/upload-capacity';
import { Documenso } from './signing/documenso';
import { config } from './config';
import { isTrustedOrigin } from './identity/origin';
import {
  actionInput,
  documentInput,
  editInput,
  feedbackInput,
  userInput,
  validate,
} from './documents/validation';
import { parseStatus } from './documents/domain';
import { platformTable } from './database/database';
const revisionSchema = z.object({ revision: z.number().int().nonnegative() }).strict();
const readSchema = z.object({ delivery: z.number().int().positive() }).strict();
const replySchema = z
  .object({
    revision: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative()),
    comments: z.string().trim().max(16000).default(''),
  })
  .strict();
@ApiTags('Identity')
@Controller('api/v1/auth')
export class IdentityController {
  constructor(@Inject(Identity) private readonly identity: Identity) {}
  @Post('login')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['username', 'password'],
      properties: {
        username: { type: 'string' },
        password: { type: 'string', format: 'password' },
      },
    },
  })
  login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (
      !isTrustedOrigin(
        req.get('origin'),
        config.origin,
        config.production,
        config.developmentLanOrigin,
      )
    )
      throw new ForbiddenException('Invalid request origin.');
    const value = validate(
      z
        .object({ username: z.string().min(1).max(100), password: z.string().min(1).max(1024) })
        .strict(),
      body,
    );
    return this.identity.login(value.username, value.password, req.ip || '', response);
  }
  @Get('me') @UseGuards(AuthGuard) me(@Req() req: AuthRequest) {
    return { user: req.user, csrfToken: req.csrf };
  }
  @Post('logout') @UseGuards(AuthGuard) logout(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.identity.logout(req, response);
  }
}
@ApiTags('Documents')
@ApiCookieAuth('perpi_session')
@UseGuards(AuthGuard)
@Controller('api/v1')
export class DocumentsController {
  constructor(
    @Inject(Documents) private readonly documents: Documents,
    @Inject(Attachments) private readonly attachments: Attachments,
    @Inject(Reporting) private readonly reporting: Reporting,
    @Inject(Adoption) private readonly adoption: Adoption,
    @Inject(Files) private readonly files: Files,
    @Inject(Documenso) private readonly signing: Documenso,
  ) {}
  @Get('lookups') lookups(@Req() req: AuthRequest) {
    return this.documents.lookups(req.user);
  }
  @Get('my-activity') async activity(@Req() req: AuthRequest) {
    const [progress, adoption] = await Promise.all([
      this.reporting.personal(req.user),
      this.adoption.personal(req.user),
    ]);
    return { ...progress, adoption };
  }
  @Get('documents') list(@Req() req: AuthRequest, @Query() query: Record<string, string>) {
    return this.documents.list(req.user, query);
  }
  @Post('documents') @ApiBody({ schema: z.toJSONSchema(documentInput) as any }) create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ) {
    return this.documents.create(
      req.user,
      validate(documentInput, body),
      req.get('Idempotency-Key') || '',
    );
  }
  @Get('documents/:routing') async detail(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
  ) {
    return {
      ...(await this.documents.detail(req.user, routing)),
      signingAvailable: Object.values(config.documenso).every(Boolean),
    };
  }
  @Patch('documents/:routing') @ApiBody({ schema: z.toJSONSchema(editInput) as any }) edit(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
    @Body() body: unknown,
  ) {
    return this.documents.edit(req.user, routing, validate(editInput, body));
  }
  @Post('documents/:routing/actions')
  @ApiBody({ schema: z.toJSONSchema(actionInput) as any })
  action(@Req() req: AuthRequest, @Param('routing') routing: string, @Body() body: unknown) {
    return this.documents.action(req.user, routing, validate(actionInput, body));
  }
  @Post('documents/:routing/feedback')
  @ApiBody({ schema: z.toJSONSchema(feedbackInput) as any })
  feedback(@Req() req: AuthRequest, @Param('routing') routing: string, @Body() body: unknown) {
    return this.documents.feedback(req.user, routing, validate(feedbackInput, body));
  }
  @Post('documents/:routing/replies')
  @UseInterceptors(
    UploadCapacity,
    FileInterceptor('file', { limits: { ...fileLimits, fields: 2, parts: 4 } }),
  )
  reply(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
    @Body() body: unknown,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.attachments.reply(req.user, routing, validate(replySchema, body), file);
  }
  @Post('documents/:routing/read')
  read(@Req() req: AuthRequest, @Param('routing') routing: string, @Body() body: unknown) {
    return this.documents.markRead(req.user, routing, validate(readSchema, body).delivery);
  }
  @Delete('documents/:routing') remove(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
    @Body() body: unknown,
  ) {
    return this.documents.remove(req.user, routing, validate(revisionSchema, body).revision);
  }
  @Get('documents/:routing/qr') async qr(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
    @Res() response: Response,
  ) {
    await this.documents.row(req.user, routing);
    const png = await QRCode.toBuffer(
      `${config.developmentLanOrigin || config.origin}/verify?routing_number=${encodeURIComponent(routing)}`,
      { width: 240, margin: 1 },
    );
    response.type('png').send(png);
  }
  @Post('documents/:routing/files')
  @UseInterceptors(UploadCapacity, FileInterceptor('file', { limits: fileLimits }))
  upload(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('revision') revision: string,
  ) {
    if (!/^\d+$/.test(revision || '')) throw new BadRequestException('A revision is required.');
    return this.files.upload(req.user, routing, file, Number(revision));
  }
  @Get('documents/:routing/attachments')
  listAttachments(@Req() req: AuthRequest, @Param('routing') routing: string) {
    return this.attachments.list(req.user, routing);
  }
  @Post('documents/:routing/attachments')
  @UseInterceptors(UploadCapacity, FileInterceptor('file', { limits: fileLimits }))
  uploadAttachment(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.attachments.upload(req.user, routing, file);
  }
  @Get('documents/:routing/attachments/:id')
  async downloadAttachment(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
    @Param('id') id: string,
  ) {
    if (!z.uuid().safeParse(id).success) throw new NotFoundException('Attachment not found.');
    const file = await this.attachments.download(req.user, routing, id);
    const filename = encodeURIComponent(file.filename).replaceAll("'", '%27');
    return new StreamableFile(file.stream, {
      type: file.mime,
      length: Number(file.byte_size),
      disposition: `attachment; filename="attachment"; filename*=UTF-8''${filename}`,
    });
  }
  @Post('documents/:routing/freeze') freeze(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
    @Body() body: unknown,
  ) {
    return this.files.freeze(req.user, routing, validate(revisionSchema, body).revision);
  }
  @Post('documents/:routing/signing') sign(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
    @Body() body: unknown,
  ) {
    return this.signing.start(req.user, routing, validate(revisionSchema, body).revision);
  }
  @Post('documents/:routing/signing/sync') sync(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
  ) {
    return this.signing.sync(req.user, routing);
  }
  @Get('documents/:routing/files/:id') async download(
    @Req() req: AuthRequest,
    @Param('routing') routing: string,
    @Param('id') id: string,
    @Res() response: Response,
  ) {
    if (!/^\d+$/.test(id)) throw new NotFoundException();
    const { file, bytes } = await this.files.download(req.user, routing, Number(id));
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="document.pdf"; filename*=UTF-8''${encodeURIComponent(file.original_filename)}`,
    );
    response.type('application/pdf').send(bytes);
  }
}
@ApiTags('Administration')
@UseGuards(AuthGuard, AdminGuard)
@Controller('api/v1')
export class AdministrationController {
  constructor(
    @Inject(Users) private readonly users: Users,
    @Inject(Reporting) private readonly reporting: Reporting,
    @Inject(Adoption) private readonly adoption: Adoption,
    @Inject(Documents) private readonly documents: Documents,
    @Inject(Metrics) private readonly metrics: Metrics,
  ) {}
  @Get('metrics') metricsReport() {
    return this.metrics.get();
  }
  @Get('adoption') adoptionReport(@Query('month') month?: string) {
    return this.adoption.report(month);
  }
  @Get('users') list() {
    return this.users.list();
  }
  @Post('users') @ApiBody({ schema: z.toJSONSchema(userInput) as any }) create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ) {
    return this.users.save(req.user, null, validate(userInput, body));
  }
  @Patch('users/:id') update(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    if (!/^\d+$/.test(id)) throw new BadRequestException('Invalid user.');
    return this.users.save(req.user, Number(id), validate(userInput, body));
  }
  @Get('reports') report(
    @Req() req: AuthRequest,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    for (const date of [from, to])
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
        throw new BadRequestException('Invalid date range.');
    return this.reporting.report(req.user, from, to);
  }
  @Get('audit') audit(@Query('routing') routing: string) {
    if (!routing) throw new BadRequestException('Routing number required.');
    return this.documents.db.query(
      `SELECT id,actor_id,action,resource,created_at FROM ${platformTable('audit_events')} WHERE resource=? ORDER BY id DESC LIMIT 200`,
      [routing],
    );
  }
}
@ApiTags('Verification')
@Controller('api/v1')
export class PublicController {
  constructor(
    @Inject(Documents) private readonly documents: Documents,
    @Inject(Documenso) private readonly signing: Documenso,
  ) {}
  @Post('signing/webhook') webhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Body() body: unknown,
  ) {
    return this.signing.webhook(
      req.get('X-Documenso-Secret') || '',
      req.rawBody || Buffer.from(JSON.stringify(body)),
      body,
    );
  }
  @Get('healthz') async health() {
    await this.documents.db.query('SELECT 1');
    return { status: 'ok' };
  }
  @Get('verify/:routing') async verify(@Param('routing') routing: string) {
    const [row] = await this.documents.db.query(
      `SELECT d.routing_number,d.status,d.is_private FROM documents d LEFT JOIN ${platformTable('document_metadata')} m ON m.routing_number COLLATE utf8mb4_general_ci=d.routing_number WHERE d.routing_number=? AND m.deleted_at IS NULL`,
      [routing],
    );
    if (!row) throw new NotFoundException('Document not found.');
    if (Number(row.is_private) === 1) return { requiresSignIn: true };
    return {
      valid: true,
      routingNumber: row.routing_number,
      status: parseStatus(row.status).status,
    };
  }
}
