// #459 The shades of the spending calendar: the days with spending are split into four levels by their own amounts, so a
// month of small amounts and a month of large ones both use every shade, and the day with the most spending always gets the
// darkest one.

/** Ascending thresholds (at most 4) from the non-zero amounts of the month; `[1]` when there is no spending. */
export function spendingBands(amounts: number[]) {
  const spent = amounts.filter((amount) => amount > 0).sort((a, b) => a - b);
  if (spent.length === 0) return [1];
  const at = (share: number) =>
    spent[Math.min(spent.length - 1, Math.floor(share * spent.length))] ?? 1;
  const bands = [spent[0] ?? 1, at(0.25), at(0.5), at(0.75)];
  // Equal thresholds would make empty levels: keep each one once, in order.
  return bands.filter((value, i) => i === 0 || value > (bands[i - 1] ?? 0));
}

/** The day with the largest spending (the earliest on a tie), or null when nothing was spent. */
export function topDay(rows: { start: string; expense: number }[]) {
  let best: { start: string; expense: number } | null = null;
  for (const row of rows) {
    if (row.expense > 0 && (best === null || row.expense > best.expense)) best = row;
  }
  return best;
}
