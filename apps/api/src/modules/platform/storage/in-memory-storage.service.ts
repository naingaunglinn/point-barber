import { Readable } from 'node:stream';

import {
  type PresignGetOptions,
  StorageObjectMissing,
  type StorageService,
  type StoredObjectInfo,
} from './storage.service.js';

// The in-memory StorageService of the unit tests (CG-ARCH-08): the same contract as the S3 one,
// with no network. `keys()` lets a test see what was stored.
export class InMemoryStorageService implements StorageService {
  private readonly objects = new Map<string, { body: Buffer; contentType: string }>();
  private readonly failing = new Set<string>();

  /** The next `head` or `delete` of `key` throws, like a bucket timeout, until `healAll()`. */
  failOn(key: string): void {
    this.failing.add(key);
  }

  healAll(): void {
    this.failing.clear();
  }

  put(key: string, body: Buffer, contentType: string): Promise<void> {
    this.objects.set(key, { body: Buffer.from(body), contentType });
    return Promise.resolve();
  }

  getStream(key: string): Promise<Readable> {
    const object = this.objects.get(key);
    if (object === undefined) return Promise.reject(new StorageObjectMissing(key));
    return Promise.resolve(Readable.from([object.body]));
  }

  head(key: string): Promise<StoredObjectInfo | null> {
    if (this.failing.has(key)) return Promise.reject(new Error(`timeout on ${key}`));
    const object = this.objects.get(key);
    return Promise.resolve(
      object === undefined
        ? null
        : { size_bytes: object.body.length, content_type: object.contentType },
    );
  }

  delete(key: string): Promise<void> {
    if (this.failing.has(key)) return Promise.reject(new Error(`timeout on ${key}`));
    this.objects.delete(key);
    return Promise.resolve();
  }

  /** A fake link for tests (design D1): `memory://<key>?expires=<n>`, with `&download=<name>` when asked. */
  presignGet(key: string, options: PresignGetOptions): Promise<string> {
    const download =
      options.downloadName === undefined
        ? ''
        : `&download=${encodeURIComponent(options.downloadName)}`;
    return Promise.resolve(`memory://${key}?expires=${options.expiresInSeconds}${download}`);
  }

  list(prefix: string): AsyncIterable<string> {
    return Readable.from(this.keys().filter((key) => key.startsWith(prefix)));
  }

  keys(): string[] {
    return [...this.objects.keys()].sort();
  }
}
