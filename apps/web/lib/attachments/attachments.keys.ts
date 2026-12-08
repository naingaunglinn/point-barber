// The query keys of the attachment links (CG-UI-07 · add-attachments-upload design D13): every query of
// lib/attachments takes its key from here. A link is made per request and lives 5 minutes, so it is a query
// of its own and never part of a list.

export const attachmentKeys = {
  url: (id: string, variant: string) => ['attachment-url', id, variant] as const,
};
