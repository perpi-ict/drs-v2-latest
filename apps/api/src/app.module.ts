import { Module } from '@nestjs/common';
import { Database } from './database/database';
import { Audit } from './audit/audit';
import { Identity, AuthGuard, AdminGuard } from './identity/identity';
import { Users } from './identity/users';
import { Documents } from './documents/documents';
import { Files } from './signing/files';
import { PrivateStorage } from './signing/storage';
import { Documenso } from './signing/documenso';
import { Reporting } from './reporting/reporting';
import { Metrics } from './reporting/metrics';
import {
  AdministrationController,
  DocumentsController,
  IdentityController,
  PublicController,
} from './app.controller';
@Module({
  controllers: [
    IdentityController,
    DocumentsController,
    AdministrationController,
    PublicController,
  ],
  providers: [
    Database,
    Audit,
    Identity,
    AuthGuard,
    AdminGuard,
    Users,
    Documents,
    Files,
    PrivateStorage,
    Documenso,
    Reporting,
    Metrics,
  ],
})
export class AppModule {}
