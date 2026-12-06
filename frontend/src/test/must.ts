/** Returns the value, or throws a clear error when a test expected it to exist. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === undefined || value === null) {
    throw new Error(`expected ${what} to be present`);
  }
  return value;
}

/** For a destructuring default, `const [first = absent('first')] = rows`: throws when the item is absent. */
export function absent(what: string): never {
  throw new Error(`expected ${what} to be present`);
}
