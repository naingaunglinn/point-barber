'use client';

import { useQuery } from '@tanstack/react-query';

import { SIGNED_URL_SECONDS } from '@point/shared';

import { signedUrl } from './attachment-calls';
import { attachmentKeys } from './attachments.keys';

// `useSignedUrl(id, variant)` (add-attachments-upload design D13): the link of a variant for an `<img>`, asked for
// when the image is on screen and again shortly before the link's own life of 5 minutes ends (a link is made per
// request and is in no table). A button that opens or downloads a file asks on its click with `signedUrl` instead.
const REFRESH_MS = (SIGNED_URL_SECONDS - 30) * 1_000;

export function useSignedUrl(id: string | null, variant = 'original') {
  return useQuery({
    queryKey: attachmentKeys.url(id ?? '', variant),
    queryFn: () => signedUrl(id ?? '', { variant }),
    enabled: id !== null,
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
    retry: false,
  });
}
