// The stable path of a public image (P8-RULE-04 · API-PUB-02): `/api/v1/public/media/<id>/original`, never a
// signed URL. `add-attachments-upload` (#17 PR 5) owns `publicMediaPath`; until it is on main this one
// builds the same string, and the public site replaces it with that function when it lands.
export const publicImagePath = (attachmentId: string | null): string | null =>
  attachmentId === null ? null : `/api/v1/public/media/${attachmentId}/original`;
