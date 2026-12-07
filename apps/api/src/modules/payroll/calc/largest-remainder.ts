// Sharing a whole-kyat total by weights so that the parts add up to it exactly (P5-RULE-02 · P5-RULE-20 ·
// D-PLT-04): each part is the floor of its exact share; the kyats left go, one each, to the largest
// remainders. Pure, bigint only.

/**
 * `tieOrder[i]` ranks `weights[i]` when two remainders are equal (the lower rank is served first); it
 * defaults to the position. Σ result = `total` whenever Σ weights > 0; a zero total or all-zero weights
 * give zeros. Negative totals or weights are a caller error.
 */
export function largestRemainder(
  total: bigint,
  weights: readonly bigint[],
  tieOrder: readonly number[] = weights.map((_, index) => index),
): bigint[] {
  if (total < 0n || weights.some((weight) => weight < 0n)) {
    throw new RangeError('largestRemainder takes a total and weights that are not negative');
  }
  const sum = weights.reduce((acc, weight) => acc + weight, 0n);
  if (total === 0n || sum === 0n) return weights.map(() => 0n);
  const exact = weights.map((weight) => ({
    share: (total * weight) / sum,
    rest: (total * weight) % sum,
  }));
  const left = Number(total - exact.reduce((acc, row) => acc + row.share, 0n));
  const served = exact
    .map((row, index) => ({ index, rest: row.rest, rank: tieOrder[index] ?? index }))
    .sort((a, b) => {
      if (a.rest !== b.rest) return a.rest > b.rest ? -1 : 1;
      return a.rank - b.rank || a.index - b.index;
    })
    .slice(0, left)
    .map((row) => row.index);
  return exact.map((row, index) => (served.includes(index) ? row.share + 1n : row.share));
}

/** One EARN line of a commission result, as the sharing needs it. */
export interface EarnLineBase {
  readonly sale_item_id: string;
  /** The sale's business date, `YYYY-MM-DD`. */
  readonly business_date: string;
  readonly base_amount: bigint;
}

/**
 * The commission of the EARN lines of one result: its `commission` shared over the lines in proportion
 * to their base, ties in the order of sale date, then sale item id (reading 11). The answer is in the
 * order of `lines`.
 */
export function earnLineCommissions(commission: bigint, lines: readonly EarnLineBase[]): bigint[] {
  const order = lines
    .map((line, index) => ({ index, key: `${line.business_date} ${line.sale_item_id}` }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const rank = lines.map((_, index) => order.findIndex((entry) => entry.index === index));
  return largestRemainder(
    commission,
    lines.map((line) => line.base_amount),
    rank,
  );
}
