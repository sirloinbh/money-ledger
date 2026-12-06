/**
 * The first row of a result that must have one: the row an INSERT or UPDATE ... RETURNING gives back, or the single
 * row of an aggregate query. An empty result is a bug, so it throws instead of returning undefined.
 */
export function onlyRow<T>(rows: readonly T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error('expected the query to return a row');
  return row;
}

/** A row that must exist, for example one read back right after it was written. Throws when it is missing. */
export function requireRow<T>(row: T | undefined): T {
  if (row === undefined) throw new Error('expected the row to exist');
  return row;
}
