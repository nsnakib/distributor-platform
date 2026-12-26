import { ApiError } from '@distributor/api-client';
import { describe, expect, it } from 'vitest';
import { hasCode, lineIdsOf, maxBaseOf, orderIdsOf, tripOrderCode } from './fulfilment-errors';

const apiError = (code: string, data?: Record<string, unknown>) =>
  new ApiError(
    409,
    {
      type: 'about:blank',
      title: code,
      status: 409,
      code,
      requestId: 'r1',
      ...(data ? { data } : {}),
    },
    null,
  );

describe('fulfilment error helpers', () => {
  it('reads order and line ids from the problem data', () => {
    expect(orderIdsOf(apiError('TRIP_ORDER_NOT_PACKED', { orderIds: ['o1', 'o2'] }))).toEqual([
      'o1',
      'o2',
    ]);
    expect(lineIdsOf(apiError('PICK_LINES_INCOMPLETE', { lineIds: ['l1'] }))).toEqual(['l1']);
    expect(maxBaseOf(apiError('PICK_QUANTITY_EXCEEDS_REQUIRED', { maxBase: 24 }))).toBe(24);
    expect(
      maxBaseOf(apiError('PICK_QUANTITY_EXCEEDS_REQUIRED', { maxBase: '24' })),
    ).toBeUndefined();
  });

  it('ignores missing or malformed data and foreign errors', () => {
    expect(orderIdsOf(apiError('TRIP_ORDER_NOT_PACKED'))).toEqual([]);
    expect(orderIdsOf(apiError('X', { orderIds: 'o1' }))).toEqual([]);
    expect(orderIdsOf(apiError('X', { orderIds: ['o1', 3, null] }))).toEqual(['o1']);
    expect(orderIdsOf(new Error('boom'))).toEqual([]);
  });

  it('recognises trip order refusals and codes', () => {
    expect(tripOrderCode(apiError('TRIP_ORDER_ALREADY_PLANNED'))).toBe(
      'TRIP_ORDER_ALREADY_PLANNED',
    );
    expect(tripOrderCode(apiError('TRIP_EMPTY'))).toBeUndefined();
    expect(hasCode(apiError('TRIP_EMPTY'), 'TRIP_EMPTY', 'X')).toBe(true);
    expect(hasCode(new Error('x'), 'TRIP_EMPTY')).toBe(false);
  });
});
