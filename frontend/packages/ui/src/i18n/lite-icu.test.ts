import IntlMessageFormat from 'intl-messageformat';
import { describe, expect, it } from 'vitest';
import { formatLiteIcu } from './lite-icu';
import bn from './messages/bn.json';
import en from './messages/en.json';

const flatten = (value: unknown, prefix = ''): [string, string][] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, child]) =>
        flatten(child, prefix ? `${prefix}.${key}` : key),
      )
    : typeof value === 'string'
      ? [[prefix, value]]
      : [];

/** Every variable name used in a message, so each can be given a value. */
const variables = (message: string): string[] =>
  [...message.matchAll(/\{\s*([a-zA-Z_][\w]*)\s*[,}]/g)].map((match) => match[1]!);

const SAMPLES = [0, 1, 2, 5, 21, 1250];

describe('LiteIcu matches intl-messageformat for every shared message', () => {
  for (const [language, messages] of [
    ['en', en],
    ['bn', bn],
  ] as const) {
    it(`in ${language}`, () => {
      for (const [key, message] of flatten(messages)) {
        for (const sample of SAMPLES) {
          const values = Object.fromEntries(
            variables(message).map((name) => [name, name === 'time' ? '2 min' : sample]),
          );
          const expected = new IntlMessageFormat(message, language, undefined, {
            ignoreTag: true,
          }).format(values);
          expect(formatLiteIcu(message, values, language), `${language} ${key} (${sample})`).toBe(
            expected,
          );
        }
      }
    });
  }

  it('handles apostrophes and quoting like ICU', () => {
    expect(formatLiteIcu("We'll text you", {}, 'en')).toBe("We'll text you");
    expect(formatLiteIcu("It''s '{'braced'}'", {}, 'en')).toBe("It's {braced}");
  });

  it('formats plurals with exact matches, # and nested arguments', () => {
    const message =
      '{count, plural, =0 {Nothing for {name}} one {# item for {name}} other {# items for {name}}}';
    expect(formatLiteIcu(message, { count: 0, name: 'Rahim' }, 'en')).toBe('Nothing for Rahim');
    expect(formatLiteIcu(message, { count: 1, name: 'Rahim' }, 'en')).toBe('1 item for Rahim');
    expect(formatLiteIcu(message, { count: 1250, name: 'Rahim' }, 'en')).toBe(
      '1,250 items for Rahim',
    );
    expect(formatLiteIcu(message, { count: 5, name: 'রহিম' }, 'bn')).toContain('৫');
  });
});
