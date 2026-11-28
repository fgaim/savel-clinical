/** Line diff (LCS), for small texts such as rule-set YAML. Generic: no clinical knowledge. */
export type DiffLine = { kind: 'same' | 'add' | 'del'; text: string; a?: number; b?: number };

export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split('\n'), b = after.split('\n');
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ kind: 'same', text: a[i]!, a: i + 1, b: j + 1 }); i++; j++; }
    else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) { out.push({ kind: 'del', text: a[i]!, a: i + 1 }); i++; }
    else { out.push({ kind: 'add', text: b[j]!, b: j + 1 }); j++; }
  }
  while (i < n) out.push({ kind: 'del', text: a[i]!, a: ++i });
  while (j < m) out.push({ kind: 'add', text: b[j]!, b: ++j });
  return out;
}

/** Only changed lines with `context` lines around them; gaps become a single '…' line. */
export function hunks(lines: DiffLine[], context = 2): (DiffLine | null)[] {
  const keep = new Set<number>();
  lines.forEach((l, i) => { if (l.kind !== 'same') for (let k = i - context; k <= i + context; k++) keep.add(k); });
  const out: (DiffLine | null)[] = [];
  let last = -2;
  lines.forEach((l, i) => { if (keep.has(i)) { if (i !== last + 1) out.push(null); out.push(l); last = i; } });
  return out;
}
