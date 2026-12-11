import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Catch, ExceptionFilter, ArgumentsHost, HttpException } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import express, { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { AppModule } from './app.module';
import { Database } from './database/database';
import { Identity, AuthRequest } from './identity/identity';
import { assertConfiguration, config } from './config';
@Catch()
class Errors implements ExceptionFilter {
  catch(error: any, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>(),
      status = error instanceof HttpException ? error.getStatus() : 500;
    response
      .status(status)
      .json({ message: status === 500 ? 'The request could not be completed.' : error.message });
    if (status === 500)
      console.error(JSON.stringify({ event: 'request_failed', code: error.code || error.name }));
  }
}
export async function bootstrap() {
  assertConfiguration();
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'], rawBody: true });
  const server = app.getHttpAdapter().getInstance();
  server.disable('x-powered-by');
  server.set('trust proxy', config.production ? 1 : false);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          frameSrc: [
            "'self'",
            ...(config.documenso.publicUrl ? [new URL(config.documenso.publicUrl).origin] : []),
          ],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: config.production ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(cookieParser());
  app.use(
    express.json({
      limit: '256kb',
      verify: (req: any, _res, buffer) => {
        req.rawBody = buffer;
      },
    }),
  );
  const verificationLimits = new Map<string, { count: number; expires: number }>();
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/v1/verify/')) return next();
    const now = Date.now();
    for (const [key, value] of verificationLimits)
      if (value.expires < now) verificationLimits.delete(key);
    const ip = req.ip || '';
    const value = verificationLimits.get(ip) || { count: 0, expires: now + 60000 };
    if (verificationLimits.size > 10000 || ++value.count > 30)
      return res.status(429).json({ message: 'Too many requests. Try again later.' });
    verificationLimits.set(ip, value);
    next();
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.useGlobalFilters(new Errors());
  await app.get(Database).initialize();
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('PERPI DRS API')
      .setVersion('1')
      .addCookieAuth('perpi_session')
      .build(),
  );
  // JSON contract is available to authenticated administrators; no public documentation console.
  server.get('/api/v1/openapi.json', async (req: AuthRequest, res: Response) => {
    try {
      await app.get(Identity).authenticate(req);
      if (req.user.role !== 'superadmin') return res.status(403).end();
      res.json(document);
    } catch {
      res.status(401).end();
    }
  });
  const legacy: Record<string, string> = {
    '/index.php': '/',
    '/login.php': '/login',
    '/dashboard.php': '/',
    '/send_form.php': '/send',
    '/archive.php': '/archive',
    '/metrics.php': '/metrics',
    '/reports.php': '/reports',
    '/create_user.php': '/users',
    '/verify_document.php': '/verify',
    '/view_document.php': '/documents/',
    '/print_slip.php': '/documents/',
  };
  app.use((req: Request, res: Response, next: NextFunction) => {
    const route = legacy[req.path];
    if (!route) return next();
    const routing = typeof req.query.routing_number === 'string' ? req.query.routing_number : '';
    res.redirect(
      302,
      route === '/documents/'
        ? route + encodeURIComponent(routing) + (req.path === '/print_slip.php' ? '/print' : '')
        : route + (routing ? '?routing_number=' + encodeURIComponent(routing) : ''),
    );
  });
  const web = resolve(__dirname, '../../web/dist');
  if (existsSync(web)) {
    app.use(express.static(web, { index: false, dotfiles: 'deny', maxAge: '1h' }));
    server.get('/{*path}', (req: Request, res: Response, next: NextFunction) =>
      req.path.startsWith('/api/') ? next() : res.sendFile(resolve(web, 'index.html')),
    );
  }
  app.enableShutdownHooks();
  await app.listen(
    config.port,
    process.env.BIND_ADDRESS || (config.production ? '0.0.0.0' : '127.0.0.1'),
  );
  console.log(`PERPI DRS API listening on ${config.port}`);
  return app;
}
if (require.main === module)
  bootstrap().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
