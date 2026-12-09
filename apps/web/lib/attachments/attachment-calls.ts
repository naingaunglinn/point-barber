import { api } from '../api/client';

// The two small calls the upload field and the files built on it need (add-attachments-upload design D13 ·
// P8.ATT.04 · P8.ATT.05). Neither keeps anything about a file in browser storage.

/** Removing a staged file from the uploader: `POST /v1/attachments/{id}/remove` with no reason (own staging file). */
export async function removeStagingAttachment(id: string): Promise<void> {
  await api(`/attachments/${id}/remove`, { method: 'POST', body: {} });
}

export interface SignedUrlOptions {
  /** `original`, `w400`, `w800` or `w1600`; the server answers the original when the picture is narrower. */
  readonly variant?: string;
  /** The link makes the browser save the original under its file name instead of showing it. */
  readonly download?: boolean;
}

/** A fresh 5-minute link (`GET /v1/attachments/{id}/url`) — one call per use, never cached by the caller. */
export async function signedUrl(id: string, options: SignedUrlOptions = {}): Promise<string> {
  const query = new URLSearchParams();
  if (options.variant !== undefined) query.set('variant', options.variant);
  if (options.download === true) query.set('download', 'true');
  const suffix = query.size === 0 ? '' : `?${query.toString()}`;
  return (await api<{ readonly url: string }>(`/attachments/${id}/url${suffix}`)).url;
}
