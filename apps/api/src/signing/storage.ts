import { Injectable } from '@nestjs/common';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { resolve, dirname } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { config } from '../config';
export const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
@Injectable()
export class PrivateStorage {
  private readonly s3 = new S3Client({ region: config.region });
  newKey() {
    const id = randomUUID();
    return `files/${id.slice(0, 2)}/${id}.pdf`;
  }
  private validate(key: string) {
    if (
      !/^files\/[a-f0-9]{2}\/[a-f0-9-]{36}\.pdf$/.test(key) &&
      !/^attachments\/[a-f0-9]{2}\/[a-f0-9-]{36}$/.test(key) &&
      !/^(files|frozen|signed|signatures)\/[a-f0-9]{2}\/[a-f0-9]{64}\/[a-zA-Z0-9.-]+$/.test(key)
    )
      throw new Error('Invalid private storage path.');
  }
  async put(key: string, bytes: Buffer, contentType = 'application/pdf') {
    this.validate(key);
    if (config.storageDriver === 's3') {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: bytes,
          ContentType: contentType,
          ServerSideEncryption: 'aws:kms',
          IfNoneMatch: '*',
        }),
      );
    } else {
      const path = resolve(config.storage, key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
    }
  }
  async get(key: string): Promise<Buffer> {
    this.validate(key);
    if (config.storageDriver === 's3') {
      const result = await this.s3.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
      if (!result.Body) throw new Error('Missing stored file.');
      return Buffer.from(await result.Body.transformToByteArray());
    }
    return readFile(resolve(config.storage, key));
  }
  async open(key: string, expectedSize: number): Promise<Readable> {
    this.validate(key);
    if (config.storageDriver === 's3') {
      const result = await this.s3.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
      if (!(result.Body instanceof Readable) || result.ContentLength !== expectedSize) {
        if (result.Body instanceof Readable) result.Body.destroy();
        throw new Error('Attachment size verification failed.');
      }
      return result.Body;
    }
    const path = resolve(config.storage, key);
    if ((await stat(path)).size !== expectedSize)
      throw new Error('Attachment size verification failed.');
    return createReadStream(path);
  }
}
