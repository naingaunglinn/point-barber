import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpStatus } from '@point/shared';
import type { UploadFunction } from '@point/ui';

import { setApiHandlers } from '../api/client';
import { refusalParams, uploadAttachment } from './upload-attachment';

// add-attachments-upload task 7.1 — "The upload field shows progress, blocks saving while it works, and shows the
// server's refusals in the user's language" (AD-FORM-16 · AD-FORM-13 · design D13): progress 0 to 1, the app headers,
// the multipart parts `file` and `purpose`, a Zawgyi name converted before sending, the 422 body mapped to
// `{ code, params }`, the `w400` link as the preview of an image, a refusal of the session handled like any call.
class FakeXhr {
  static last: FakeXhr | undefined;
  method = '';
  url = '';
  withCredentials = false;
  readonly headers: Record<string, string> = {};
  readonly upload: {
    onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void;
  } = {};
  onload: (() => void) | undefined;
  onerror: (() => void) | undefined;
  onabort: (() => void) | undefined;
  status = 0;
  responseText = '';
  sent: FormData | undefined;
  aborted = false;
  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: FormData) {
    this.sent = body;
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  answer(status: number, body: unknown) {
    this.status = status;
    this.responseText = typeof body === 'string' ? body : JSON.stringify(body);
    this.onload?.();
  }
}

const A1 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const D1 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e71';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  FakeXhr.last = undefined;
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const file = (name = 'logo-a.png', type = 'image/png') =>
  new File([new Uint8Array([1, 2, 3])], name, { type });
const xhr = () => {
  if (FakeXhr.last === undefined) throw new Error('no request');
  return FakeXhr.last;
};
const sentFile = () => {
  const part = xhr().sent?.get('file');
  if (!(part instanceof File)) throw new Error('no file part');
  return part;
};
const image = { width: 600, height: 600, variants: ['original', 'w400'] };

describe('uploadAttachment', () => {
  it('Scenario: Progress and the busy state — 0 to 1, the app headers, the cookie, the two parts', async () => {
    const progress: number[] = [];
    const promise = uploadAttachment(file(), 'image', (fraction) => progress.push(fraction));
    const request = xhr();
    expect([request.method, request.url, request.withCredentials]).toStrictEqual([
      'POST',
      '/api/v1/attachments',
      true,
    ]);
    expect(request.headers).toStrictEqual({ 'X-Requested-With': 'point-app', 'X-Client': 'web' });
    expect(request.sent?.get('purpose')).toBe('image');
    expect(sentFile().name).toBe('logo-a.png');
    request.upload.onprogress?.({ lengthComputable: true, loaded: 0, total: 100 });
    request.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 });
    request.upload.onprogress?.({ lengthComputable: false, loaded: 70, total: 0 });
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ url: 'http://bucket/w400.webp?X-Amz=1' }), {
        status: HttpStatus.OK,
      }),
    );
    request.answer(201, { id: A1, image });
    await expect(promise).resolves.toStrictEqual({
      attachment_id: A1,
      preview_url: 'http://bucket/w400.webp?X-Amz=1',
    });
    expect(progress).toStrictEqual([0, 0.5, 1]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`/api/v1/attachments/${A1}/url?variant=w400`);
  });

  it('a picture narrower than 400 px still asks for the w400 link (the server answers the original)', async () => {
    const promise = uploadAttachment(file(), 'image', () => undefined);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ url: 'http://bucket/o' }), { status: HttpStatus.OK }),
    );
    xhr().answer(201, { id: A1, image: { width: 300, height: 300, variants: ['original'] } });
    await expect(promise).resolves.toStrictEqual({
      attachment_id: A1,
      preview_url: 'http://bucket/o',
    });
  });

  it('a failed thumbnail link does not fail the upload', async () => {
    const promise = uploadAttachment(file(), 'image', () => undefined);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ code: 'not_found' }), { status: HttpStatus.NOT_FOUND }),
    );
    xhr().answer(201, { id: A1, image });
    await expect(promise).resolves.toStrictEqual({ attachment_id: A1, preview_url: null });
  });

  it('a document has no preview and asks for no link', async () => {
    const promise = uploadAttachment(
      file('nrc-front.pdf', 'application/pdf'),
      'document',
      () => undefined,
    );
    expect(xhr().sent?.get('purpose')).toBe('document');
    xhr().answer(201, { id: D1, image: null });
    await expect(promise).resolves.toStrictEqual({ attachment_id: D1, preview_url: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is the upload function of a form once its purpose is fixed', async () => {
    const upload: UploadFunction = (chosen, onProgress) =>
      uploadAttachment(chosen, 'document', onProgress);
    const promise = upload(file('contract.pdf', 'application/pdf'), () => undefined);
    xhr().answer(201, { id: D1, image: null });
    await expect(promise).resolves.toMatchObject({ attachment_id: D1 });
  });

  it('Scenario: A Zawgyi file name is converted before the request', async () => {
    const promise = uploadAttachment(
      file('ေဘာင္ခ်ာ.jpg', 'image/jpeg'),
      'document',
      () => undefined,
    );
    expect(sentFile().name).toBe('ဘောင်ချာ.jpg');
    xhr().answer(201, { id: D1, image: null });
    await promise;
  });

  it('Scenario: A wrong file behind a right name — the 422 body becomes { code, params } with the list joined', async () => {
    const promise = uploadAttachment(file('holiday.jpg', 'image/jpeg'), 'image', () => undefined);
    xhr().answer(422, {
      code: 'file_type_not_allowed',
      context: { allowed: ['JPEG', 'PNG', 'WebP', 'HEIC'] },
    });
    await expect(promise).rejects.toStrictEqual({
      code: 'file_type_not_allowed',
      params: { allowed: 'JPEG, PNG, WebP, HEIC' },
    });
  });

  it('Scenario: Too large — max_mb is a parameter', async () => {
    const promise = uploadAttachment(file(), 'image', () => undefined);
    xhr().answer(422, { code: 'file_too_large', context: { max_mb: 5 } });
    await expect(promise).rejects.toStrictEqual({ code: 'file_too_large', params: { max_mb: 5 } });
  });

  it('a Zawgyi name the browser could not convert comes back as zawgyi_text', async () => {
    const promise = uploadAttachment(file(), 'image', () => undefined);
    xhr().answer(400, { code: 'zawgyi_text' });
    await expect(promise).rejects.toStrictEqual({ code: 'zawgyi_text', params: {} });
  });

  it('a 500, an odd 201 and a network failure are shown as a plain error', async () => {
    const failing = uploadAttachment(file(), 'image', () => undefined);
    xhr().answer(500, { code: 'bucket_down', context: { secret: 'x' } });
    await expect(failing).rejects.toStrictEqual({ code: 'internal_error' });
    const odd = uploadAttachment(file(), 'image', () => undefined);
    xhr().answer(201, { id: 'not-an-id', image: null });
    await expect(odd).rejects.toStrictEqual({ code: 'internal_error' });
    const page = uploadAttachment(file(), 'image', () => undefined);
    xhr().answer(502, '<html>Bad gateway</html>');
    await expect(page).rejects.toStrictEqual({ code: 'internal_error' });
    const offline = uploadAttachment(file(), 'image', () => undefined);
    xhr().onerror?.();
    await expect(offline).rejects.toStrictEqual({ code: 'unknown' });
  });

  it('a lost session reaches the session handlers like any other call', async () => {
    const onUnauthorized = vi.fn();
    const onForbidden = vi.fn();
    const remove = setApiHandlers({ onUnauthorized, onForbidden });
    const first = uploadAttachment(file(), 'image', () => undefined);
    xhr().answer(401, { code: 'session_revoked', reason: 1 });
    await expect(first).rejects.toMatchObject({ code: 'session_revoked' });
    expect(onUnauthorized).toHaveBeenCalledOnce();
    const second = uploadAttachment(file(), 'image', () => undefined);
    xhr().answer(403, { code: 'csrf' });
    await expect(second).rejects.toMatchObject({ code: 'csrf' });
    expect(onForbidden).toHaveBeenCalledOnce();
    remove();
  });

  it('cancel — the signal drops the request and rejects with AbortError; a spent signal sends nothing', async () => {
    const controller = new AbortController();
    const promise = uploadAttachment(file(), 'image', () => undefined, controller.signal);
    controller.abort();
    expect(xhr().aborted).toBe(true);
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    FakeXhr.last = undefined;
    await expect(
      uploadAttachment(file(), 'image', () => undefined, controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeXhr.last).toBeUndefined();
  });
});

describe('refusalParams', () => {
  it('keeps strings and numbers, joins a list, drops anything else', () => {
    expect(
      refusalParams({
        reason: 'expired',
        max_mb: 5,
        allowed: ['A', 'B'],
        nested: { a: 1 },
        none: null,
      }),
    ).toStrictEqual({ reason: 'expired', max_mb: 5, allowed: 'A, B' });
    expect(refusalParams(undefined)).toStrictEqual({});
  });
});
