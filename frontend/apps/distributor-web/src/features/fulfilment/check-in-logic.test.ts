import { describe, expect, it } from 'vitest';
import { checkInSheet } from '../../../test/return-fixtures';
import {
  buildCheckInRequest,
  EMPTY_DRAFT,
  isComplete,
  missingOf,
  parseCount,
  reasonChips,
  summarize,
  varianceKind,
  varianceOf,
} from './check-in-logic';

describe('check-in logic', () => {
  it('computes counted minus expected', () => {
    expect(varianceOf(24, '20')).toBe(-4);
    expect(varianceOf(24, '24')).toBe(0);
    expect(varianceOf(24, '30')).toBe(6);
    expect(varianceOf(24, '')).toBeNull();
    expect(varianceOf(24, 'abc')).toBeNull();
    expect(varianceKind(-4)).toBe('short');
    expect(varianceKind(6)).toBe('over');
    expect(varianceKind(0)).toBe('match');
    expect(varianceKind(null)).toBe('pending');
  });

  it('accepts only whole numbers from zero', () => {
    expect(parseCount('0')).toBe(0);
    expect(parseCount(' 12 ')).toBe(12);
    expect(parseCount('-1')).toBeNull();
    expect(parseCount('1.5')).toBeNull();
    expect(parseCount(undefined)).toBeNull();
  });

  it('lists what is still missing', () => {
    const sheet = checkInSheet();
    expect(missingOf(sheet, EMPTY_DRAFT)).toEqual({
      productIds: ['prod-1', 'prod-2'],
      returnIds: ['ret-v1'],
    });
    const done = {
      ...EMPTY_DRAFT,
      counts: { 'prod-1': '24', 'prod-2': '6' },
      decisions: { 'ret-v1': 'APPROVE' as const },
    };
    expect(isComplete(missingOf(sheet, done))).toBe(true);
  });

  it('summarises differing products and decisions', () => {
    const summary = summarize(checkInSheet(), {
      counts: { 'prod-1': '20', 'prod-2': '6' },
      decisions: { 'ret-v1': 'REJECT' },
      conditions: {},
    });
    expect(summary).toEqual({ differing: 1, approved: 0, rejected: 1 });
  });

  it('builds the request: every count, lines only for approved returns', () => {
    const sheet = checkInSheet();
    const draft = {
      counts: { 'prod-1': '20', 'prod-2': '6' },
      decisions: { 'ret-v1': 'APPROVE' as const },
      conditions: { 'rl-v1': 'DAMAGED' as const },
    };
    expect(buildCheckInRequest(sheet, draft)).toEqual({
      lines: [
        { productId: 'prod-1', countedBase: 20 },
        { productId: 'prod-2', countedBase: 6 },
      ],
      returns: [
        {
          returnId: 'ret-v1',
          decision: 'APPROVE',
          lines: [
            { returnLineId: 'rl-v1', condition: 'DAMAGED' },
            { returnLineId: 'rl-v2', condition: 'DAMAGED' },
          ],
        },
      ],
    });
    expect(
      buildCheckInRequest(sheet, { ...draft, decisions: { 'ret-v1': 'REJECT' } }).returns,
    ).toEqual([{ returnId: 'ret-v1', decision: 'REJECT' }]);
  });

  it('orders the cause chips and drops empty ones', () => {
    expect(reasonChips({ byReason: { REFUSED: 20, SHORT: 4, DAMAGED: 0, ODD: 1 } })).toEqual([
      ['SHORT', 4],
      ['REFUSED', 20],
      ['ODD', 1],
    ]);
  });
});
