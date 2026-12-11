import { Module } from '@nestjs/common';
import { Database } from './database/database';
import { Audit } from './audit/audit';
import { Identity, AuthGuard, AdminGuard } from './identity/identity';
import { Users } from './identity/users';
import { Documents } from './documents/documents';
import { Attachments } from './documents/attachments';
import { Files } from './signing/files';
import { UploadCapacity } from './signing/upload-capacity';
import { PrivateStorage } from './signing/storage';
import { Documenso } from './signing/documenso';
import { Reporting } from './reporting/reporting';
import { Adoption } from './reporting/adoption';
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
    Attachments,
    Files,
    UploadCapacity,
    PrivateStorage,
    Documenso,
    Reporting,
    Adoption,
    Metrics,
  ],
})
export class AppModule {}
