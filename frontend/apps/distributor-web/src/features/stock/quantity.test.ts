import { describe, expect, it } from 'vitest';
import {
  breakdownBase,
  parseWholeNumber,
  selectableUnits,
  toBase,
  toBaseFromText,
} from './quantity';

const units = [
  { unitName: 'PCS', factorToBase: 1, status: 'ACTIVE' },
  { unitName: 'DOZEN', factorToBase: 12, status: 'ACTIVE' },
  { unitName: 'CASE', factorToBase: 24, status: 'ACTIVE' },
];

describe('breakdownBase', () => {
  it('splits into the largest units first with exact integer math', () => {
    expect(breakdownBase(130, units)).toEqual({
      negative: false,
      parts: [
        { unitName: 'CASE', count: 5 },
        { unitName: 'PCS', count: 10 },
      ],
    });
    expect(breakdownBase(36, units)?.parts).toEqual([
      { unitName: 'CASE', count: 1 },
      { unitName: 'DOZEN', count: 1 },
    ]);
  });

  it('handles zero, negatives and huge quantities', () => {
    expect(breakdownBase(0, units)?.parts).toEqual([{ unitName: 'PCS', count: 0 }]);
    expect(breakdownBase(-25, units)).toEqual({
      negative: true,
      parts: [
        { unitName: 'CASE', count: 1 },
        { unitName: 'PCS', count: 1 },
      ],
    });
    expect(
      breakdownBase(Number.MAX_SAFE_INTEGER, [units[0]!, { ...units[2]!, factorToBase: 7 }]),
    ).toEqual({
      negative: false,
      parts: [
        { unitName: 'CASE', count: 1_286_742_750_677_284 },
        { unitName: 'PCS', count: 3 },
      ],
    });
  });

  it('is null without a bigger unit, a base unit or an integer', () => {
    expect(breakdownBase(10, [units[0]!])).toBeNull();
    expect(breakdownBase(10, [units[2]!])).toBeNull();
    expect(breakdownBase(1.5, units)).toBeNull();
  });

  it('ignores archived units', () => {
    expect(breakdownBase(48, [units[0]!, { ...units[2]!, status: 'ARCHIVED' }])).toBeNull();
  });
});

describe('toBase and parseWholeNumber', () => {
  it('multiplies exactly and refuses what does not fit', () => {
    expect(toBase(5, 24)).toBe(120);
    expect(toBase(Number.MAX_SAFE_INTEGER, 2)).toBeNull();
    expect(toBase(1.5, 2)).toBeNull();
  });

  it('accepts only whole numbers', () => {
    expect(parseWholeNumber(' 42 ')).toBe(42);
    expect(parseWholeNumber('4.2')).toBeNull();
    expect(parseWholeNumber('-1')).toBeNull();
    expect(parseWholeNumber('')).toBeNull();
  });
});

describe('selectableUnits and toBaseFromText', () => {
  it('lists active units smallest first', () => {
    const mixed = [units[2]!, { ...units[1]!, status: 'ARCHIVED' }, units[0]!];
    expect(selectableUnits(mixed).map((unit) => unit.unitName)).toEqual(['PCS', 'CASE']);
    expect(selectableUnits(undefined)).toEqual([]);
  });

  it('turns typed text into base units, accepting Bengali digits', () => {
    expect(toBaseFromText('5', 24)).toBe(120);
    expect(toBaseFromText('\u09E7\u09E6', 12)).toBe(120);
    expect(toBaseFromText('1.5', 24)).toBeNull();
    expect(toBaseFromText('', 24)).toBeNull();
  });
});
