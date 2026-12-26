import { describe, expect, it } from 'vitest';
import { diffJson, showValue } from './json-diff';

describe('diffJson', () => {
  it('finds added, removed and changed keys and leaves equal ones unchanged', () => {
    const rows = diffJson(
      { name: 'Old', status: 'ACTIVE', phone: '0171' },
      { name: 'New', status: 'ACTIVE', city: 'Dhaka' },
    );
    expect(rows).toEqual([
      { path: 'city', kind: 'added', after: 'Dhaka' },
      { path: 'name', kind: 'changed', before: 'Old', after: 'New' },
      { path: 'phone', kind: 'removed', before: '0171' },
      { path: 'status', kind: 'unchanged', before: 'ACTIVE', after: 'ACTIVE' },
    ]);
  });

  it('treats a creation (no before) as all added and a deletion (no after) as all removed', () => {
    expect(diffJson(null, { a: 1, b: 2 }).map((row) => row.kind)).toEqual(['added', 'added']);
    expect(diffJson({ a: 1 }, null).map((row) => row.kind)).toEqual(['removed']);
    expect(diffJson(null, null)).toEqual([]);
  });

  it('walks nested objects with dotted paths and compares arrays as one value', () => {
    const rows = diffJson(
      { address: { city: 'Dhaka', zip: '1200' }, roles: ['A', 'B'] },
      { address: { city: 'Khulna', zip: '1200' }, roles: ['A', 'C'] },
    );
    expect(rows.map((row) => [row.path, row.kind])).toEqual([
      ['address.city', 'changed'],
      ['address.zip', 'unchanged'],
      ['roles', 'changed'],
    ]);
  });

  it('tells null from a missing key', () => {
    const rows = diffJson({ note: null }, {});
    expect(rows).toEqual([{ path: 'note', kind: 'removed', before: null }]);
    expect(diffJson({}, { note: null })).toEqual([{ path: 'note', kind: 'added', after: null }]);
  });

  it('shows strings as they are and everything else as JSON', () => {
    expect(showValue('text')).toBe('text');
    expect(showValue(12)).toBe('12');
    expect(showValue(null)).toBe('null');
    expect(showValue(['a'])).toBe('["a"]');
    expect(showValue({ a: 1 })).toBe('{"a":1}');
  });
});
