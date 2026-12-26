export type DiffKind = 'added' | 'removed' | 'changed' | 'unchanged';

export interface DiffRow {
  /** Dotted path of the key (`address.city`); array items are compared as one value. */
  path: string;
  kind: DiffKind;
  before?: unknown;
  after?: unknown;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Leaf values by dotted path; an empty object is itself a leaf. */
const flatten = (value: unknown, prefix = '', into = new Map<string, unknown>()) => {
  if (isObject(value) && Object.keys(value).length > 0) {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, into);
    }
  } else if (prefix !== '') {
    into.set(prefix, value);
  }
  return into;
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Added, removed and changed keys between the `before` and `after` snapshots of an audit entry
 * (either may be null: a creation has no before, a deletion no after). Rows are sorted by path.
 */
export const diffJson = (before: unknown, after: unknown): DiffRow[] => {
  const left = flatten(before ?? {});
  const right = flatten(after ?? {});
  const paths = [...new Set([...left.keys(), ...right.keys()])].sort((a, b) => a.localeCompare(b));
  return paths.map((path): DiffRow => {
    const inBefore = left.has(path);
    const inAfter = right.has(path);
    if (inBefore && !inAfter) return { path, kind: 'removed', before: left.get(path) };
    if (!inBefore && inAfter) return { path, kind: 'added', after: right.get(path) };
    const was = left.get(path);
    const now = right.get(path);
    return same(was, now)
      ? { path, kind: 'unchanged', before: was, after: now }
      : { path, kind: 'changed', before: was, after: now };
  });
};

/** Text of a value in the diff: strings as they are, everything else as compact JSON. */
export const showValue = (value: unknown): string =>
  typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
