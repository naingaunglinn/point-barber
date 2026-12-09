// The query keys of the audit screens; a list and one row read separately.
export const auditKeys = {
  all: ['audit'] as const,
  list: (filter: unknown) => ['audit', 'list', filter] as const,
  event: (id: string) => ['audit', 'event', id] as const,
};
