import type { PickTaskLine } from '@distributor/api-client';
import { describe, expect, it } from 'vitest';
import {
  draftIssue,
  draftOf,
  findLineForCode,
  isDirty,
  recordOf,
  shortLines,
  stepQuantity,
  unrecordedLines,
} from './pick-logic';

const line = (overrides: Partial<PickTaskLine> = {}): PickTaskLine => ({
  id: 'l1',
  orderLineId: 'ol1',
  productId: 'p1',
  sku: 'COLA-250',
  productName: 'Cola 250 ml',
  baseUnit: 'PCS',
  isFree: false,
  quantityToPickBase: 24,
  quantityPickedBase: null,
  shortReason: null,
  ...overrides,
});

describe('draftIssue', () => {
  it('needs a quantity that is a whole number within what is required', () => {
    const l = line();
    expect(draftIssue(l, { quantity: '', reason: '', note: '' })).toBe('quantityRequired');
    expect(draftIssue(l, { quantity: '2.5', reason: '', note: '' })).toBe('quantityInvalid');
    expect(draftIssue(l, { quantity: '25', reason: '', note: '' })).toBe('exceeds');
    expect(draftIssue(l, { quantity: '24', reason: '', note: '' })).toBeNull();
  });

  it('needs a reason whenever less than required is picked, zero included', () => {
    const l = line();
    expect(draftIssue(l, { quantity: '23', reason: '', note: '' })).toBe('reasonRequired');
    expect(draftIssue(l, { quantity: '0', reason: '', note: '' })).toBe('reasonRequired');
    expect(draftIssue(l, { quantity: '0', reason: 'NOT_FOUND', note: '' })).toBeNull();
  });
});

describe('recordOf', () => {
  it('sends the reason and note only with a short line', () => {
    const l = line();
    expect(recordOf(l, { quantity: '24', reason: 'DAMAGED', note: '' })).toEqual({
      quantityPickedBase: 24,
    });
    expect(recordOf(l, { quantity: '20', reason: 'DAMAGED', note: ' crate broken ' })).toEqual({
      quantityPickedBase: 20,
      shortReason: 'DAMAGED',
      note: 'crate broken',
    });
  });
});

describe('isDirty and draftOf', () => {
  it('starts clean from the recorded value and turns dirty on a change', () => {
    const recorded = line({ quantityPickedBase: 20, shortReason: 'OUT_OF_STOCK' });
    const draft = draftOf(recorded);
    expect(draft).toEqual({ quantity: '20', reason: 'OUT_OF_STOCK', note: '' });
    expect(isDirty(recorded, draft)).toBe(false);
    expect(isDirty(recorded, { ...draft, quantity: '21' })).toBe(true);
    expect(isDirty(recorded, { ...draft, reason: 'DAMAGED' })).toBe(true);
    expect(isDirty(line(), draftOf(line()))).toBe(false);
  });
});

describe('stepQuantity', () => {
  it('stays between zero and the required quantity', () => {
    const l = line({ quantityToPickBase: 3 });
    expect(stepQuantity(l, { quantity: '', reason: '', note: '' }, 1)).toBe('1');
    expect(stepQuantity(l, { quantity: '', reason: '', note: '' }, -1)).toBe('2');
    expect(stepQuantity(l, { quantity: '0', reason: '', note: '' }, -1)).toBe('0');
    expect(stepQuantity(l, { quantity: '3', reason: '', note: '' }, 1)).toBe('3');
  });
});

describe('lines of a task', () => {
  it('finds unrecorded and short lines', () => {
    const lines = [
      line({ id: 'a', quantityPickedBase: 24 }),
      line({ id: 'b', quantityPickedBase: 20, shortReason: 'DAMAGED' }),
      line({ id: 'c' }),
    ];
    expect(unrecordedLines(lines).map((l) => l.id)).toEqual(['c']);
    expect(shortLines(lines).map((s) => [s.line.id, s.shortBase])).toEqual([['b', 4]]);
  });
});

describe('findLineForCode', () => {
  const lines = [
    line({ id: 'paid', quantityPickedBase: 24 }),
    line({ id: 'free', isFree: true, quantityToPickBase: 2 }),
    line({ id: 'other', productId: 'p2', sku: 'WATER-1L' }),
  ];

  it('matches a SKU ignoring case and spaces, preferring a line still to do', () => {
    expect(findLineForCode(lines, ' cola-250 ')?.id).toBe('free');
    expect(findLineForCode(lines, 'WATER-1L')?.id).toBe('other');
  });

  it('matches a barcode of the product', () => {
    const barcodes = new Map([['p2', ['8901234567890']]]);
    expect(findLineForCode(lines, '8901234567890', barcodes)?.id).toBe('other');
  });

  it('falls back to the first match when every match is complete, and to nothing for unknown codes', () => {
    const done = [line({ id: 'x', quantityPickedBase: 24 })];
    expect(findLineForCode(done, 'COLA-250')?.id).toBe('x');
    expect(findLineForCode(lines, 'NOPE')).toBeUndefined();
    expect(findLineForCode(lines, '  ')).toBeUndefined();
  });
});
