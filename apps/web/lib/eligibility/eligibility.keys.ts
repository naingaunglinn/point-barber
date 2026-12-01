// The query keys of Settings › Eligibility (CG-UI-07 · add-service-eligibility design D6): every query and
// invalidation of lib/eligibility takes its key from here. `branch` reaches every date of one branch.

export const eligibilityKeys = {
  all: ['eligibility'] as const,
  branch: (branchId: string) => ['eligibility', branchId] as const,
  matrix: (branchId: string, asOf: string) => ['eligibility', branchId, asOf] as const,
};
