import { z } from 'zod';

import {
  ErrorCode,
  HttpStatus,
  type UploadPurpose,
  attachmentSchema,
  normalizeMyanmarText,
} from '@point/shared';

import { PUBLIC_API_BASE } from '../../env';
import { notifyRefusal, problemOf } from '../api/client';
import { signedUrl } from './attachment-calls';

// The upload client of the staff app (add-attachments-upload design D13 · P8.ATT.01 · AD-FORM-16 · AD-FORM-13 ·
// API-AUD-02): `uploadAttachment(file, purpose, onProgress)` is what the shared `AttachmentUploader` calls once a
// form fixes the purpose (`(file, onProgress) => uploadAttachment(file, 'image', onProgress)`). It sends the
// multipart request with the cookie and the app headers on an XHR (a `fetch` has no upload progress), reports
// progress from 0 to 1, and resolves with the new staging attachment and, for an image, a short-lived link of its
// `w400` variant for the thumbnail. A Zawgyi file name is converted to Unicode before it is sent. A refusal rejects
// with `{ code, params }` — the uploader shows `error.<code>` with them. A 401 or 403 also reaches the session
// layer's handlers, as for every `fetch` call. Nothing about a file is kept in browser storage.

export interface UploadedAttachment {
  readonly attachment_id: string;
  readonly preview_url: string | null;
}

/** What a refusal rejects with: the problem's code and the parameters of its `context` the text uses. */
export interface UploadRefusal {
  readonly code: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

// Only what the client reads of the 201 body; the strict shape is the server's mapper's to keep.
const createdSchema = z.looseObject({
  id: attachmentSchema.shape.id,
  image: attachmentSchema.shape.image,
});

/** `context` of a problem as the parameters of its text: scalars as they are, a list joined by ", ". */
export function refusalParams(context: unknown): Readonly<Record<string, string | number>> {
  if (context === null || typeof context !== 'object') return {};
  const params: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(context)) {
    if (typeof value === 'string' || typeof value === 'number') params[name] = value;
    else if (Array.isArray(value)) params[name] = value.map(String).join(', ');
  }
  return params;
}

function refusalOf(status: number, body: unknown): UploadRefusal {
  const problem = problemOf(status, body);
  notifyRefusal(status, problem);
  // A server fault says nothing a user can act on, and its context is not for the screen.
  if (status >= HttpStatus.INTERNAL_SERVER_ERROR) return { code: ErrorCode.INTERNAL_ERROR };
  return { code: problem.code, params: refusalParams(problem.context) };
}

/** The thumbnail of an image: its `w400` link (the server answers the original for a narrower picture); null when none. */
async function previewOf(created: z.infer<typeof createdSchema>): Promise<string | null> {
  if (created.image === null) return null;
  try {
    return await signedUrl(created.id, { variant: 'w400' });
  } catch {
    return null;
  }
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const aborted = () => new DOMException('The upload was cancelled.', 'AbortError');

/**
 * `POST /v1/attachments`. `signal` cancels a running upload: the request is dropped and the promise rejects with an
 * `AbortError` (a cancelled upload leaves no row — the server judges the file only when all of it has arrived).
 */
export function uploadAttachment(
  file: File,
  purpose: UploadPurpose,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<UploadedAttachment> {
  const name = normalizeMyanmarText(file.name).text;
  const form = new FormData();
  form.append('file', file, name);
  form.append('purpose', purpose);
  return new Promise<UploadedAttachment>((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(aborted());
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${PUBLIC_API_BASE}/attachments`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'point-app');
    xhr.setRequestHeader('X-Client', 'web');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    xhr.onerror = () => reject({ code: 'unknown' } satisfies UploadRefusal);
    xhr.onabort = () => reject(aborted());
    xhr.onload = () => {
      const body = parsed(xhr.responseText);
      if (xhr.status !== HttpStatus.CREATED) {
        reject(refusalOf(xhr.status, body));
        return;
      }
      const created = createdSchema.safeParse(body);
      if (!created.success) {
        reject({ code: ErrorCode.INTERNAL_ERROR } satisfies UploadRefusal);
        return;
      }
      onProgress(1);
      void previewOf(created.data).then((preview_url) =>
        resolve({ attachment_id: created.data.id, preview_url }),
      );
    };
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}
