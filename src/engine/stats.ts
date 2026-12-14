const logFactorials: number[] = [0];
function lf(n: number): number {
  for (let i = logFactorials.length; i <= n; i++) logFactorials[i] = logFactorials[i - 1]! + Math.log(i);
  return logFactorials[n]!;
}

/**
 * One-sided Fisher exact test on the table [[a, b], [c, d]]:
 * the probability of seeing `a` or more in the first cell with the margins fixed.
 */
export function fisherOneSided(a: number, b: number, c: number, d: number): number {
  const row1 = a + b;
  const col1 = a + c;
  const n = a + b + c + d;
  const col2 = n - col1;
  let p = 0;
  for (let x = a; x <= Math.min(row1, col1); x++) {
    if (row1 - x > col2) continue;
    p += Math.exp(lf(col1) - lf(x) - lf(col1 - x) + lf(col2) - lf(row1 - x) - lf(col2 - row1 + x) - lf(n) + lf(row1) + lf(n - row1));
  }
  return Math.min(1, p);
}

export function jaccard(a: Iterable<string>, b: Iterable<string>): number {
  const left = new Set(a);
  const right = new Set(b);
  const union = new Set([...left, ...right]);
  if (union.size === 0) return 0;
  return [...left].filter((x) => right.has(x)).length / union.size;
}
