import { describe, expect, it } from 'vitest';
import { ret, returnLine } from '../../../test/return-fixtures';
import {
  alreadyReturnedByLine,
  checkQuantity,
  creditTotalMinor,
  parseStatusFilter,
  returnableBase,
  returnActions,
  statusFilterValue,
} from './return-logic';

describe('return logic', () => {
  it('reads and writes the comma separated status filter in list order', () => {
    expect(parseStatusFilter('RECEIVED, REQUESTED,NOPE')).toEqual(['REQUESTED', 'RECEIVED']);
    expect(statusFilterValue(['RECEIVED', 'REQUESTED'])).toBe('REQUESTED,RECEIVED');
    expect(statusFilterValue([])).toBe('');
  });

  it('adds up the line credits', () => {
    expect(
      creditTotalMinor([
        returnLine({ lineCreditMinor: 60000 }),
        returnLine({ lineCreditMinor: 2500 }),
      ]),
    ).toBe(62500);
  });

  it('offers the actions of each status', () => {
    expect(returnActions('REQUESTED')).toEqual({ approve: true, reject: true, receive: false });
    expect(returnActions('APPROVED')).toEqual({ approve: false, reject: false, receive: true });
    expect(returnActions('RECEIVED')).toEqual({ approve: false, reject: false, receive: false });
    expect(returnActions('REJECTED')).toEqual({ approve: false, reject: false, receive: false });
  });

  it('caps a return at delivered minus what other returns claim, ignoring rejected ones', () => {
    const claimed = alreadyReturnedByLine([
      ret({ status: 'RECEIVED', lines: [returnLine({ orderLineId: 'a', quantityBase: 5 })] }),
      ret({ status: 'REQUESTED', lines: [returnLine({ orderLineId: 'a', quantityBase: 3 })] }),
      ret({ status: 'REJECTED', lines: [returnLine({ orderLineId: 'a', quantityBase: 100 })] }),
    ]);
    expect(claimed.get('a')).toBe(8);
    expect(returnableBase(44, claimed.get('a') ?? 0)).toBe(36);
    expect(returnableBase(4, 9)).toBe(0);
  });

  it('checks typed quantities against the cap', () => {
    expect(checkQuantity('', 10)).toEqual({ value: null });
    expect(checkQuantity(' 7 ', 10)).toEqual({ value: 7 });
    expect(checkQuantity('10', 10)).toEqual({ value: 10 });
    expect(checkQuantity('11', 10)).toEqual({ value: 11, problem: 'tooMany' });
    expect(checkQuantity('0', 10).problem).toBe('invalid');
    expect(checkQuantity('2.5', 10).problem).toBe('invalid');
    expect(checkQuantity('-1', 10).problem).toBe('invalid');
  });
});
