'use client';

import { useQuery } from '@tanstack/react-query';

import type { AttachmentView } from '@point/shared';

import { api } from '../api/client';
import { employeeKeys } from './employees.keys';

// The documents of an employee for the Documents tab (add-employee-documents design D6 · P8.DOC.01 · AD-EMP-02):
// the live kind-1 files, newest first, with no URL — a link is asked for on a click only (owner ED3 = A), so
// reading the list writes no audit row. Read again whenever the tab opens: another admin may have added or
// removed a file.

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

export function useEmployeeDocuments(id: string) {
  return useQuery({
    queryKey: employeeKeys.documents(id),
    queryFn: async () =>
      (await api<{ items: AttachmentView[] }>(`/employees/${id}/documents`)).items,
    ...LIVE,
    retry: false,
  });
}

const TYPE_NAMES: Readonly<Record<string, string>> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
};
const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1_048_576;

/** The name of the file format of a stored file: `application/pdf` → `PDF` (a stored image is JPEG, PNG or WebP). */
export function documentTypeName(mimeType: string): string {
  return TYPE_NAMES[mimeType] ?? mimeType.split('/').at(-1)?.toUpperCase() ?? mimeType;
}

/** KB with one decimal, or MB from 1,048,576 bytes: 153,600 → `150.0 KB` (design D6). */
export function documentSize(bytes: number): string {
  return bytes >= BYTES_PER_MB
    ? `${(bytes / BYTES_PER_MB).toFixed(1)} MB`
    : `${(bytes / BYTES_PER_KB).toFixed(1)} KB`;
}
