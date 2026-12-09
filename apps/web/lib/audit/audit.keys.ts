// The query keys of the audit screens; the list.
export const auditKeys = {
  all: ['audit'] as const,
  list: (filter: unknown) => ['audit', 'list', filter] as const,
};
