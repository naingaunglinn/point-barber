import { createServer, type Server, type Socket } from 'node:net';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';

import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';

import type { AppConfig } from '../../../common/config/config.js';
import { InMemoryStorageService } from './in-memory-storage.service.js';
import { S3_TIMEOUTS, S3StorageService, type S3Sender } from './s3-storage.service.js';
import { StorageObjectMissing, type StorageService } from './storage.service.js';

// add-walkin-visit-checkout task 3.4 — one contract for both StorageServices (ADR-014 · CG-ARCH-08):
// the in-memory fake of the unit tests and the S3 implementation, here on a stub client that answers
// like S3 (NotFound on a missing head, NoSuchKey on a missing get). The round trip against a real
// S3 API (MinIO) is test/storage.int.test.ts.

const config = {
  env: {
    S3_ENDPOINT: 'http://localhost:9000',
    S3_REGION: 'us-east-1',
    S3_BUCKET_APP: 'point-test',
    S3_ACCESS_KEY_ID: 'key',
    S3_SECRET_ACCESS_KEY: 'secret',
  },
} as unknown as AppConfig;

/** A stub of S3Client.send over a map; it records every command it was sent. */
class StubS3 implements S3Sender {
  readonly sent: object[] = [];
  private readonly objects = new Map<string, { body: Buffer; type: string }>();

  send(command: object): Promise<unknown> {
    this.sent.push(command);
    const missing = (name: string) =>
      Promise.reject(Object.assign(new Error(name), { name, $metadata: { httpStatusCode: 404 } }));
    if (command instanceof PutObjectCommand) {
      const { Key, Body, ContentType } = command.input;
      this.objects.set(String(Key), { body: Body as Buffer, type: String(ContentType) });
      return Promise.resolve({});
    }
    if (command instanceof ListObjectsV2Command) {
      // Pages of `MaxKeys`; the continuation token is the offset of the next key (add-jobs-panel D8).
      const { Prefix, MaxKeys = 1_000, ContinuationToken } = command.input;
      const keys = [...this.objects.keys()].filter((k) => k.startsWith(Prefix ?? '')).sort();
      const from = Number(ContinuationToken ?? 0);
      const next = from + MaxKeys;
      return Promise.resolve({
        Contents: keys.slice(from, next).map((Key) => ({ Key })),
        IsTruncated: next < keys.length,
        NextContinuationToken: next < keys.length ? String(next) : undefined,
      });
    }
    const key = String((command as { input: { Key?: string } }).input.Key);
    const object = this.objects.get(key);
    if (command instanceof GetObjectCommand) {
      return object === undefined
        ? missing('NoSuchKey')
        : Promise.resolve({ Body: Readable.from([object.body]) });
    }
    if (command instanceof HeadObjectCommand) {
      return object === undefined
        ? missing('NotFound')
        : Promise.resolve({ ContentLength: object.body.length, ContentType: object.type });
    }
    if (command instanceof DeleteObjectCommand) {
      this.objects.delete(key);
      return Promise.resolve({});
    }
    return Promise.reject(new Error('unexpected command'));
  }
}

const implementations: [string, () => StorageService][] = [
  ['InMemoryStorageService', () => new InMemoryStorageService()],
  ['S3StorageService', () => new S3StorageService(config, new StubS3())],
];

const KEY = 'att/2026/10/0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70/original.pdf';

describe.each(implementations)('%s', (_, make) => {
  it('stores, describes, streams and deletes an object', async () => {
    const storage = make();
    await storage.put(KEY, Buffer.from('%PDF-1.7 receipt'), 'application/pdf');
    expect(await storage.head(KEY)).toStrictEqual({
      size_bytes: 16,
      content_type: 'application/pdf',
    });
    expect(await text(await storage.getStream(KEY))).toBe('%PDF-1.7 receipt');
    await storage.delete(KEY);
    expect(await storage.head(KEY)).toBeNull();
  });

  it('a missing object: head is null, getStream throws StorageObjectMissing', async () => {
    const storage = make();
    expect(await storage.head(KEY)).toBeNull();
    await expect(storage.getStream(KEY)).rejects.toBeInstanceOf(StorageObjectMissing);
  });

  it('deleting a missing object is not an error; put replaces', async () => {
    const storage = make();
    await storage.delete(KEY);
    await storage.put(KEY, Buffer.from('one'), 'image/png');
    await storage.put(KEY, Buffer.from('second'), 'image/png');
    expect((await storage.head(KEY))?.size_bytes).toBe(6);
  });
});

// add-jobs-panel task 4.1 — `list(prefix)` (design D8): keys under `att/` only, 2,500 objects across 3 pages
// (1,000 + 1,000 + 500), an empty result is an empty iterable. The bucket lists current objects only.
describe.each(implementations)('%s list', (_, make) => {
  const collect = async (storage: StorageService, prefix: string): Promise<string[]> => {
    const keys: string[] = [];
    for await (const key of storage.list(prefix)) keys.push(key);
    return keys;
  };

  it('yields the keys under the prefix only, across pages', async () => {
    const storage = make();
    for (let i = 0; i < 2_500; i += 1) {
      await storage.put(
        `att/2026/10/${String(i).padStart(4, '0')}/original.png`,
        Buffer.from('x'),
        'image/png',
      );
    }
    await storage.put('exports/2026/10/other.csv', Buffer.from('x'), 'text/csv');
    const keys = await collect(storage, 'att/');
    expect(keys).toHaveLength(2_500);
    expect(new Set(keys).size).toBe(2_500);
    expect(keys.every((key) => key.startsWith('att/'))).toBe(true);
  });

  it('an empty prefix result is an empty iterable', async () => {
    expect(await collect(make(), 'att/')).toStrictEqual([]);
  });
});

describe('S3StorageService list pages', () => {
  it('asks for pages of 1,000 and follows the continuation token (1,000 + 1,000 + 500)', async () => {
    const client = new StubS3();
    const storage = new S3StorageService(config, client);
    for (let i = 0; i < 2_500; i += 1) {
      await storage.put(
        `att/2026/10/${String(i).padStart(4, '0')}/original.png`,
        Buffer.from('x'),
        'image/png',
      );
    }
    client.sent.length = 0;
    for await (const key of storage.list('att/')) void key;
    const lists = client.sent.filter((command) => command instanceof ListObjectsV2Command);
    expect(lists.map((command) => (command as ListObjectsV2Command).input.MaxKeys)).toStrictEqual([
      1_000, 1_000, 1_000,
    ]);
    expect(
      lists.map((command) => (command as ListObjectsV2Command).input.ContinuationToken),
    ).toStrictEqual([undefined, '1000', '2000']);
  });
});

describe('S3StorageService', () => {
  it('addresses the configured bucket with the key and content type', async () => {
    const client = new StubS3();
    await new S3StorageService(config, client).put(KEY, Buffer.from('x'), 'application/pdf');
    expect((client.sent[0] as PutObjectCommand).input).toMatchObject({
      Bucket: 'point-test',
      Key: KEY,
      ContentType: 'application/pdf',
    });
  });

  it('passes on an error that is not a missing object', async () => {
    const failing: S3Sender = {
      send: () =>
        Promise.reject(Object.assign(new Error('AccessDenied'), { name: 'AccessDenied' })),
    };
    const storage = new S3StorageService(config, failing);
    await expect(storage.head(KEY)).rejects.toThrow('AccessDenied');
    await expect(storage.getStream(KEY)).rejects.toThrow('AccessDenied');
    await expect(storage.ensureBucket()).rejects.toThrow('AccessDenied');
  });

  it('ensureBucket (development and test, task 3.5): creates a missing bucket, leaves an existing one', async () => {
    const answers = (bucket: 'missing' | 'there'): S3Sender & { sent: object[] } => {
      const sent: object[] = [];
      return {
        sent,
        send(command: object) {
          sent.push(command);
          if (command instanceof HeadBucketCommand && bucket === 'missing') {
            return Promise.reject(
              Object.assign(new Error('NotFound'), {
                name: 'NotFound',
                $metadata: { httpStatusCode: 404 },
              }),
            );
          }
          return Promise.resolve({});
        },
      };
    };
    const missing = answers('missing');
    expect(await new S3StorageService(config, missing).ensureBucket()).toBe('created');
    expect(missing.sent.map((command) => command.constructor)).toStrictEqual([
      HeadBucketCommand,
      CreateBucketCommand,
    ]);
    expect((missing.sent[1] as CreateBucketCommand).input).toStrictEqual({ Bucket: 'point-test' });
    const there = answers('there');
    expect(await new S3StorageService(config, there).ensureBucket()).toBe('exists');
    expect(there.sent).toHaveLength(1);
  });
});

describe('S3StorageService — a bucket that never answers (CG-ERR-06 · guideline row 89)', () => {
  /** A TCP endpoint that accepts every connection and never answers. */
  async function silentEndpoint(): Promise<{ url: string; server: Server; sockets: Socket[] }> {
    const sockets: Socket[] = [];
    const server = createServer((socket) => sockets.push(socket));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    return { url: `http://127.0.0.1:${port}`, server, sockets };
  }

  it('the production client times out after 5 s per attempt', () => {
    expect(S3_TIMEOUTS).toStrictEqual({ connectionTimeout: 5_000, requestTimeout: 5_000 });
  });

  it('fails the call within the budget instead of waiting for the OS', async () => {
    const silent = await silentEndpoint();
    try {
      const storage = new S3StorageService(
        { env: { ...config.env, S3_ENDPOINT: silent.url } } as unknown as AppConfig,
        undefined,
        { connectionTimeout: 200, requestTimeout: 200 },
      );
      const started = Date.now();
      await expect(storage.head('receipts/x.pdf')).rejects.toThrow();
      // 3 attempts of 200 ms plus the SDK's back-off between them.
      expect(Date.now() - started).toBeLessThan(4_000);
    } finally {
      for (const socket of silent.sockets) socket.destroy();
      await new Promise<void>((resolve) => silent.server.close(() => resolve()));
    }
  });
});

// add-attachments-upload task 2.6 — P8.ATT.04 · ADR-014 decision 4 · design D9: a link is signed locally,
// lives the given seconds, names the host a browser reaches, and carries the download name encoded.
describe('presignGet', () => {
  const link = async (cfg: AppConfig, options: { downloadName?: string } = {}) =>
    new URL(
      await new S3StorageService(cfg, new StubS3()).presignGet(KEY, {
        expiresInSeconds: 300,
        ...options,
      }),
    );
  const withPublic = (S3_PUBLIC_ENDPOINT?: string) =>
    ({ env: { ...config.env, S3_PUBLIC_ENDPOINT } }) as unknown as AppConfig;

  it('expires after 300 seconds, in the bucket path, signed, with no bucket call', async () => {
    const client = new StubS3();
    const url = new URL(
      await new S3StorageService(config, client).presignGet(KEY, { expiresInSeconds: 300 }),
    );
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    expect(url.pathname).toBe(`/point-test/${KEY}`);
    expect(url.searchParams.has('response-content-disposition')).toBe(false);
    expect(client.sent).toHaveLength(0);
  });

  it('uses S3_ENDPOINT when S3_PUBLIC_ENDPOINT is not set, and S3_PUBLIC_ENDPOINT when it is', async () => {
    expect((await link(config)).origin).toBe('http://localhost:9000');
    expect((await link(withPublic('https://files.point.test'))).origin).toBe(
      'https://files.point.test',
    );
  });

  it('asks the browser to save the file: attachment; filename*=UTF-8 with the name percent-encoded', async () => {
    const url = await link(config, { downloadName: 'nrc front.pdf' });
    expect(url.searchParams.get('response-content-disposition')).toBe(
      "attachment; filename*=UTF-8''nrc%20front.pdf",
    );
  });

  it('encodes the characters a header parameter must not carry: quote, parentheses, asterisk, Myanmar letters', async () => {
    const url = await link(config, { downloadName: "a'(b)*.pdf မြန်မာ" });
    const disposition = url.searchParams.get('response-content-disposition') ?? '';
    expect(disposition).toMatch(/^attachment; filename\*=UTF-8''[A-Za-z0-9%._-]+$/);
    expect(disposition).toContain('%27%28b%29%2A.pdf%20');
  });

  it('the in-memory fake answers memory://<key>?expires=<n>', async () => {
    expect(await new InMemoryStorageService().presignGet(KEY, { expiresInSeconds: 300 })).toBe(
      `memory://${KEY}?expires=300`,
    );
  });
});
