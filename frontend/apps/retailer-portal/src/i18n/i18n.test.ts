import ui_bn from '@distributor/ui/messages/bn.json';
import ui_en from '@distributor/ui/messages/en.json';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import bn from './bn.json';
import en from './en.json';

interface Tree {
  [key: string]: Tree | string;
}

const flatten = (tree: Tree, prefix = ''): string[] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [prefix + key] : flatten(value, `${prefix}${key}.`),
  );

const values = (tree: Tree): string[] =>
  Object.values(tree).flatMap((value) => (typeof value === 'string' ? [value] : values(value)));

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !name.includes('.test.') ? [path] : [];
  });

describe('portal messages', () => {
  const enKeys = flatten(en).sort();
  const bnKeys = flatten(bn).sort();

  it('has the same keys in English and Bangla', () => {
    expect(bnKeys.filter((key) => !enKeys.includes(key))).toEqual([]);
    expect(enKeys.filter((key) => !bnKeys.includes(key))).toEqual([]);
  });

  it('has no empty text', () => {
    expect(values(en).filter((text) => text.trim() === '')).toEqual([]);
    expect(values(bn).filter((text) => text.trim() === '')).toEqual([]);
  });

  it('uses the same {placeholders} in both languages', () => {
    const names = (text: string) =>
      [...text.matchAll(/\{(\w+)\s*[,}]/g)].map((match) => match[1]).sort();
    const get = (tree: Tree, key: string) =>
      key.split('.').reduce<Tree | string>((node, part) => (node as Tree)[part]!, tree) as string;
    const mismatched = enKeys.filter(
      (key) => JSON.stringify(names(get(en, key))) !== JSON.stringify(names(get(bn, key))),
    );
    expect(mismatched).toEqual([]);
  });

  it('contains Bangla script in the Bangla catalogue (UTF-8 intact)', () => {
    expect(JSON.stringify(bn)).toMatch(/[\u0980-\u09FF]/);
    expect(JSON.stringify(bn)).not.toContain('\uFFFD');
  });

  it('defines every literal t("key") used by the portal', () => {
    const known = new Set([...enKeys, ...flatten(ui_en), ...flatten(ui_bn)]);
    const missing: string[] = [];
    for (const file of sources(join(__dirname, '..'))) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/\bt\(\s*'([a-zA-Z][\w.]*)'/g)) {
        const key = match[1] ?? '';
        if (!known.has(key)) missing.push(`${file.split('/src/')[1]}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('keeps every portal error code in the shared catalogue or the portal overrides', () => {
    const codes = new Set([
      ...Object.keys((ui_en as { errors: { codes: object } }).errors.codes),
      ...Object.keys((en as unknown as { errors: { codes: object } }).errors.codes),
    ]);
    for (const code of [
      'CART_VERSION_CONFLICT',
      'CART_EMPTY',
      'STOCK_INSUFFICIENT',
      'ORDER_INVALID_TRANSITION',
      'RETURN_WINDOW_EXPIRED',
      'RETURN_QUANTITY_EXCEEDS_DELIVERED',
      'RETURN_ORDER_NOT_DELIVERED',
      'OTP_INVALID',
      'OTP_EXPIRED',
      'OTP_TOO_MANY_ATTEMPTS',
      'OTP_RESEND_TOO_SOON',
      'OTP_RATE_LIMITED',
      'OTP_DAILY_CAP_REACHED',
    ]) {
      expect(codes.has(code), code).toBe(true);
    }
  });
});
