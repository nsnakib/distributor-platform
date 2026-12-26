import enShared from '../../../../packages/ui/src/i18n/messages/en.json';
import { describe, expect, it } from 'vitest';
import bn from './bn.json';
import en from './en.json';

const flatten = (value: unknown, prefix = ''): string[] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, child]) =>
        flatten(child, prefix ? `${prefix}.${key}` : key),
      )
    : [prefix];

// Source of every screen; `t('literal.key')` calls must resolve in the app or shared catalogue.
const sources = import.meta.glob<string>('../**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('distributor-web messages', () => {
  it('English and Bangla define exactly the same keys', () => {
    expect(flatten(bn).sort()).toEqual(flatten(en).sort());
  });

  it('has no empty messages', () => {
    const empty = (messages: unknown) =>
      flatten(messages).filter((key) => {
        const value = key
          .split('.')
          .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], messages);
        return typeof value !== 'string' || value.trim() === '';
      });
    expect(empty(en)).toEqual([]);
    expect(empty(bn)).toEqual([]);
  });

  it('defines every key the screens ask for with a literal t() call', () => {
    const known = new Set([...flatten(en), ...flatten(enShared)]);
    const missing: string[] = [];
    for (const [file, source] of Object.entries(sources)) {
      if (/\.test\.tsx?$/.test(file)) continue;
      for (const match of source.matchAll(/\bt\(\s*'([A-Za-z][\w.]*)'/g)) {
        const key = match[1] ?? '';
        if (!known.has(key)) missing.push(`${file}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
