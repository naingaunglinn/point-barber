// The query keys of the global search (CG-UI-07 · add-global-search design D4): one entry per searched text.

export const searchKeys = {
  all: ['search'] as const,
  result: (text: string) => ['search', text] as const,
};
