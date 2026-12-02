import { ErrorCode } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { type UsageBranchSources, resolveUsageBranch } from './usage-branch.js';

// add-stock-levels-usage task 3.1 — spec "The usage branch is the clock-in branch, else the single shift
// branch, else the only assigned branch" (P6-RULE-06 · SL1 ★ · design D9): each of the five outcomes with
// fakes. Branch ids stand for B1 / B2 / B3; the assigned branches arrive in branch-code order.
const B1 = 'b1';
const B2 = 'b2';
const B3 = 'b3';

const sources = (
  parts: Partial<{ open: string | null; shifts: string[]; assigned: string[] }> = {},
): UsageBranchSources & { readonly calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    openRecordBranch: () => {
      calls.push('open');
      return Promise.resolve(parts.open ?? null);
    },
    shiftBranches: () => {
      calls.push('shifts');
      return Promise.resolve(parts.shifts ?? []);
    },
    assignedBranches: () => {
      calls.push('assigned');
      return Promise.resolve(parts.assigned ?? []);
    },
  };
};

const refusal = async (promise: Promise<string>) => {
  const error: unknown = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  if (!(error instanceof ProblemException)) throw new Error('expected a ProblemException');
  return error;
};

describe('resolveUsageBranch', () => {
  it('uses the branch sent and reads nothing', async () => {
    const fake = sources({ open: B2 });
    expect(await resolveUsageBranch(B3, fake)).toBe(B3);
    expect(fake.calls).toStrictEqual([]);
  });

  it('1. the branch of the open clock-in record wins over the shift and the assignments', async () => {
    const fake = sources({ open: B2, shifts: [B1], assigned: [B1, B2, B3] });
    expect(await resolveUsageBranch(undefined, fake)).toBe(B2);
    expect(fake.calls).toStrictEqual(['open']);
  });

  it('2. without a record, the one branch of today shifts', async () => {
    const fake = sources({ shifts: [B1], assigned: [B1, B2, B3] });
    expect(await resolveUsageBranch(undefined, fake)).toBe(B1);
    expect(fake.calls).toStrictEqual(['open', 'shifts']);
  });

  it('3. shifts at two branches decide nothing: the only assignment does, else the choice is asked', async () => {
    expect(await resolveUsageBranch(null, sources({ shifts: [B1, B3], assigned: [B1] }))).toBe(B1);
    const error = await refusal(
      resolveUsageBranch(null, sources({ shifts: [B1, B3], assigned: [B1, B3] })),
    );
    expect(error.code).toBe(ErrorCode.BRANCH_REQUIRED);
  });

  it('4. no record, no shift: the only branch of today assignments', async () => {
    const fake = sources({ assigned: [B1] });
    expect(await resolveUsageBranch(undefined, fake)).toBe(B1);
    expect(fake.calls).toStrictEqual(['open', 'shifts', 'assigned']);
  });

  it('5. several assigned branches answer 422 branch_required with them in branch-code order', async () => {
    const error = await refusal(resolveUsageBranch(undefined, sources({ assigned: [B1, B2, B3] })));
    expect(error.status).toBe(422);
    expect(error.code).toBe(ErrorCode.BRANCH_REQUIRED);
    expect(error.options.context).toStrictEqual({ branch_ids: [B1, B2, B3] });
  });

  it('no assignment at all answers 422 branch_required with no branch', async () => {
    const error = await refusal(resolveUsageBranch(undefined, sources()));
    expect(error.options.context).toStrictEqual({ branch_ids: [] });
  });
});
