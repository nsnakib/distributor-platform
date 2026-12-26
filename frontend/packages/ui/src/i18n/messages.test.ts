import { describe, expect, it } from 'vitest';
import { FIELD_ERROR_CODES, KNOWN_ERROR_CODES, STATUS_FALLBACKS } from '../errors/catalogue';
import bn from './messages/bn.json';
import en from './messages/en.json';

const flatten = (value: unknown, prefix = ''): string[] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, child]) =>
        flatten(child, prefix ? `${prefix}.${key}` : key),
      )
    : [prefix];

describe('shared message files', () => {
  it('English and Bangla define exactly the same keys', () => {
    expect(flatten(bn).sort()).toEqual(flatten(en).sort());
  });

  it.each(KNOWN_ERROR_CODES)('has an English and a Bangla message for %s', (code) => {
    expect(en.errors.codes[code]).toBeTruthy();
    expect(bn.errors.codes[code]).toBeTruthy();
  });

  it('has messages for every field code and status fallback', () => {
    for (const code of FIELD_ERROR_CODES) {
      expect(en.errors.fields[code]).toBeTruthy();
      expect(bn.errors.fields[code]).toBeTruthy();
    }
    for (const status of STATUS_FALLBACKS) {
      expect(en.errors.status[status]).toBeTruthy();
      expect(bn.errors.status[status]).toBeTruthy();
    }
  });
});
