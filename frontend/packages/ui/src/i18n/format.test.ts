import { describe, expect, it } from 'vitest';
import { createFormatters } from './format';

describe('Intl formatters', () => {
  it('formats money from minor units with the tenant currency', () => {
    expect(createFormatters({ language: 'en', currency: 'BDT' }).money(125000)).toContain(
      '1,250.00',
    );
    // Bangla uses Bengali digits and South Asian grouping (UX 8.2).
    expect(createFormatters({ language: 'bn', currency: 'BDT' }).money(12500000)).toContain(
      '১,২৫,০০০.০০',
    );
  });

  it('formats money with the exponent of the currency (BDT 2, JPY 0, KWD 3)', () => {
    const en = (currency: string) => createFormatters({ language: 'en', currency });
    expect(en('BDT').money(125050)).toContain('1,250.50');
    expect(en('JPY').money(1250)).toContain('1,250');
    expect(en('JPY').money(1250)).not.toContain('.');
    expect(en('KWD').money(1250500)).toContain('1,250.500');
  });

  it('formats basis points as a percentage', () => {
    const f = createFormatters({ language: 'en' });
    expect(f.percentFromBps(500)).toBe('5%');
    expect(f.percentFromBps(1250)).toBe('12.5%');
    expect(f.percentFromBps(5)).toBe('0.05%');
    expect(createFormatters({ language: 'bn' }).percentFromBps(500)).toContain('৫');
  });

  it('formats dates in the tenant time zone', () => {
    const f = createFormatters({ language: 'en', timeZone: 'Asia/Dhaka' });
    expect(f.dateTime('2026-12-15T09:30:00Z')).toMatch(/3:30\s?PM/);
  });

  it('formats relative times and durations', () => {
    const f = createFormatters({ language: 'en' });
    const now = Date.parse('2026-12-15T10:00:00Z');
    expect(f.relative('2026-12-15T09:50:00Z', now)).toBe('10 minutes ago');
    expect(f.duration(125)).toBe('2 min 5 sec');
  });

  it('requires a currency for money', () => {
    expect(() => createFormatters({ language: 'en' }).money(100)).toThrow();
  });
});
