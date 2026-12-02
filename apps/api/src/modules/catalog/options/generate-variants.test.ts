import { variantKey } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { diffVariants, generateVariants } from './generate-variants.js';

// add-option-services task 2.1 — P2-RULE-02 · CG-TEST-03 · design D10: the Cartesian product of the active
// values and the diff of its keys against the variants the service has.
const id = (n: number) => `0199a3f2-0000-7000-8c00-${n.toString().padStart(12, '0')}`;
const [BLACK, BROWN, RED, SHORT, MEDIUM, LONG, SOFT] = [1, 2, 3, 4, 5, 6, 7].map(id) as [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

/** The variants a service holds, as `variants.id` + `variant_key`, one per combination. */
function stored(groups: readonly (readonly string[])[]) {
  return generateVariants(groups).map((combination, index) => ({
    id: id(100 + index),
    key: combination.key,
  }));
}

describe('generateVariants', () => {
  it('Scenario: 2 × 3 values give 6 combinations, group 1 value outermost', () => {
    const combinations = generateVariants([
      [BLACK, BROWN],
      [SHORT, MEDIUM, LONG],
    ]);
    expect(combinations.map((c) => c.valueIds)).toStrictEqual([
      [BLACK, SHORT],
      [BLACK, MEDIUM],
      [BLACK, LONG],
      [BROWN, SHORT],
      [BROWN, MEDIUM],
      [BROWN, LONG],
    ]);
    expect(combinations.map((c) => c.key)).toStrictEqual(
      combinations.map((c) => variantKey(c.valueIds)),
    );
    expect(new Set(combinations.map((c) => c.key)).size).toBe(6);
  });

  it('one group gives one combination per value; no group gives none', () => {
    expect(generateVariants([[SHORT, LONG]]).map((c) => c.valueIds)).toStrictEqual([
      [SHORT],
      [LONG],
    ]);
    expect(generateVariants([])).toStrictEqual([]);
  });

  it('a group without values gives no combination at all', () => {
    expect(generateVariants([[BLACK], []])).toStrictEqual([]);
  });
});

describe('diffVariants', () => {
  const grid = [
    [BLACK, BROWN],
    [SHORT, MEDIUM, LONG],
  ] as const;

  it('Scenario: the same values keep every variant — nothing to archive or create', () => {
    const current = stored(grid);
    const diff = diffVariants(current, generateVariants(grid));
    expect(diff.keep).toStrictEqual(current);
    expect([diff.archive, diff.create]).toStrictEqual([[], []]);
  });

  it('Scenario: add Red → 3 new keys, the 6 earlier kept', () => {
    const current = stored(grid);
    const diff = diffVariants(current, generateVariants([[BLACK, BROWN, RED], [...grid[1]]]));
    expect(diff.keep).toStrictEqual(current);
    expect(diff.archive).toStrictEqual([]);
    expect(diff.create.map((c) => c.valueIds)).toStrictEqual([
      [RED, SHORT],
      [RED, MEDIUM],
      [RED, LONG],
    ]);
  });

  it('Scenario: a rename changes no key — the value keeps its id', () => {
    const current = stored(grid);
    // A rename sends the same ids: the target is built from ids, never from names.
    const diff = diffVariants(current, generateVariants(grid));
    expect(diff.create).toStrictEqual([]);
    expect(diff.archive).toStrictEqual([]);
  });

  it('Scenario: a reorder changes no key — the key sorts the ids', () => {
    const current = stored(grid);
    const diff = diffVariants(
      current,
      generateVariants([
        [BROWN, BLACK],
        [LONG, SHORT, MEDIUM],
      ]),
    );
    expect(diff.keep).toHaveLength(6);
    expect([diff.archive, diff.create]).toStrictEqual([[], []]);
  });

  it('Scenario: archive Brown → its 3 keys archived, the Black ones kept', () => {
    const current = stored(grid);
    const diff = diffVariants(current, generateVariants([[BLACK], [...grid[1]]]));
    expect(diff.keep).toStrictEqual(current.slice(0, 3));
    expect(diff.archive).toStrictEqual(current.slice(3));
    expect(diff.create).toStrictEqual([]);
  });

  it('Scenario: a group-count change → every key is new and every variant archived', () => {
    const current = stored([[SHORT, LONG]]);
    const diff = diffVariants(current, generateVariants([[SHORT, LONG], [SOFT]]));
    expect(diff.keep).toStrictEqual([]);
    expect(diff.archive).toStrictEqual(current);
    expect(diff.create.map((c) => c.valueIds)).toStrictEqual([
      [SHORT, SOFT],
      [LONG, SOFT],
    ]);
    const down = diffVariants(stored(grid), generateVariants([[BLACK, BROWN]]));
    expect(down.keep).toStrictEqual([]);
    expect(down.archive).toHaveLength(6);
    expect(down.create).toHaveLength(2);
  });
});
