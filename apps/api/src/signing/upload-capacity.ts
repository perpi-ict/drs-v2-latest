import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  ServiceUnavailableException,
} from '@nestjs/common';
import { finalize } from 'rxjs';
import type { Response } from 'express';

export const MAX_UPLOAD_BYTES = 15_000_000;
// Multer signals its file limit when it reaches the configured size.
export const fileLimits = { fileSize: MAX_UPLOAD_BYTES + 1, files: 1, fields: 1, parts: 3 };

@Injectable()
export class UploadCapacity implements NestInterceptor {
  private active = 0;

  intercept(context: ExecutionContext, next: CallHandler) {
    if (this.active >= 3) {
      context.switchToHttp().getResponse<Response>().setHeader('Retry-After', '3');
      throw new ServiceUnavailableException('Uploads are busy. Try again in a few seconds.');
    }
    this.active++;
    return next.handle().pipe(finalize(() => this.active--));
  }
}
