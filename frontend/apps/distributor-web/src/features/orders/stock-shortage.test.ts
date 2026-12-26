import { ApiError, type ProblemDetails } from '@distributor/api-client';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { order, orderLine } from '../../../test/order-fixtures';
import { isUncertain, useAttemptKey } from './attempt-key';
import {
  describeShorts,
  namedLinesOfOrder,
  reduceOrderLines,
  reduceToAvailable,
  shortLinesOf,
} from './stock-shortage';

const stockError = (errors: NonNullable<ProblemDetails['errors']>) =>
  new ApiError(
    422,
    {
      type: 'about:blank',
      title: 'Not enough stock',
      status: 422,
      code: 'STOCK_INSUFFICIENT',
      requestId: 'r1',
      errors,
    },
    null,
  );

describe('shortLinesOf', () => {
  it('reads index, product and availableBase from errors[]', () => {
    const error = stockError([
      {
        pointer: '/lines/0',
        code: 'STOCK_INSUFFICIENT',
        data: { productId: 'prod-1', requestedBase: 264, availableBase: 200 },
      },
      { pointer: '/lines/2', code: 'STOCK_INSUFFICIENT', data: { availableBase: -5 } },
    ]);
    expect(shortLinesOf(error)).toEqual([
      { index: 0, productId: 'prod-1', requestedBase: 264, availableBase: 200 },
      { index: 2, productId: undefined, requestedBase: undefined, availableBase: 0 },
    ]);
  });

  it('is empty for any other error', () => {
    expect(shortLinesOf(new ApiError(422, null, null))).toEqual([]);
    expect(shortLinesOf(new Error('x'))).toEqual([]);
  });
});

describe('reduceToAvailable', () => {
  it('shares the available stock of one product between its lines in order', () => {
    const quantities = reduceToAvailable(
      [
        { productId: 'p', quantity: 3, factor: 24 },
        { productId: 'p', quantity: 10, factor: 1 },
        { productId: 'q', quantity: 4, factor: 1 },
      ],
      [{ index: 0, productId: 'p', requestedBase: 82, availableBase: 80 }],
    );
    // 80 base units: 3 cases use 72, the remaining 8 go to the pieces line.
    expect(quantities).toEqual([3, 8, 4]);
  });

  it('gives 0 when less than one whole unit is available', () => {
    expect(
      reduceToAvailable(
        [{ productId: 'p', quantity: 2, factor: 24 }],
        [{ index: 0, productId: 'p', requestedBase: 48, availableBase: 23 }],
      ),
    ).toEqual([0]);
  });

  it('falls back to the line index when the error has no product id', () => {
    expect(
      reduceToAvailable(
        [{ productId: 'p', quantity: 5, factor: 1 }],
        [{ index: 0, productId: undefined, requestedBase: 5, availableBase: 2 }],
      ),
    ).toEqual([2]);
  });
});

describe('reduceOrderLines', () => {
  const saved = order({
    lines: [
      orderLine({ id: 'l1', quantity: 11, quantityBase: 264, manualDiscountBps: 250 }),
      orderLine({ id: 'l2', productId: 'prod-2', quantity: 3, quantityBase: 3, unitId: 'unit-9' }),
      orderLine({ id: 'l3', productId: 'prod-3', isFree: true, quantity: 1, quantityBase: 1 }),
    ],
  });

  it('builds the PATCH lines: paid lines only, discounts kept, empty lines left out', () => {
    const result = reduceOrderLines(saved, [
      { index: 0, productId: 'prod-1', requestedBase: 264, availableBase: 200 },
      { index: 1, productId: 'prod-2', requestedBase: 3, availableBase: 0 },
    ]);
    expect(result).toEqual({
      lines: [{ productId: 'prod-1', unitId: 'unit-2', quantity: 8, manualDiscountBps: 250 }],
      dropped: 1,
      changed: true,
    });
  });

  it('describes short products in the unit of the order', () => {
    const views = describeShorts(namedLinesOfOrder(saved), [
      { index: 0, productId: 'prod-1', requestedBase: 264, availableBase: 200 },
    ]);
    expect(views).toEqual([
      {
        key: 'prod-1',
        name: 'Cola 250 ml',
        unitName: 'CASE',
        ordered: 11,
        availableUnits: 8,
        availableBase: 200,
      },
    ]);
  });
});

describe('attempt keys', () => {
  it('treats network errors, 5xx, 429 and "in progress" as uncertain', () => {
    expect(isUncertain(ApiError.network(new Error('x')))).toBe(true);
    expect(isUncertain(new ApiError(502, null, null))).toBe(true);
    expect(isUncertain(new ApiError(429, null, null))).toBe(true);
    expect(isUncertain(new ApiError(422, null, null))).toBe(false);
    expect(isUncertain(new ApiError(412, null, null))).toBe(false);
  });

  it('reuses the key while uncertain and replaces it after a definite answer', () => {
    const { result } = renderHook(() => useAttemptKey());
    const first = result.current.get();
    expect(result.current.get()).toBe(first);
    result.current.settle(ApiError.network(new Error('x')));
    expect(result.current.get()).toBe(first);
    result.current.settle(new ApiError(422, null, null));
    expect(result.current.get()).not.toBe(first);
    const second = result.current.get();
    result.current.settle();
    expect(result.current.get()).not.toBe(second);
  });
});
