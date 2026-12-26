import { ApiError } from '@distributor/api-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryDraftStore } from './draft-store';
import {
  checkDraft,
  isBlankDraft,
  keyFor,
  newDraft,
  parseDiscountBps,
  parseQuantity,
  reduceDraft,
  settleDraft,
  toCreateBody,
  type DraftLine,
  type OrderDraft,
} from './order-draft';

const line = (overrides: Partial<DraftLine> = {}): DraftLine => ({
  uid: 'u1',
  productId: 'prod-1',
  sku: 'COLA-250',
  name: 'Cola 250 ml',
  unitId: 'unit-2',
  units: [
    { id: 'unit-1', unitName: 'PCS', factorToBase: 1 },
    { id: 'unit-2', unitName: 'CASE', factorToBase: 24 },
  ],
  quantity: '2',
  discountPct: '',
  ...overrides,
});

const filled = (overrides: Partial<OrderDraft> = {}): OrderDraft => ({
  ...newDraft(),
  retailer: { id: 'ret-1', code: 'RT-0001', name: 'Rahman General Store' },
  lines: [line()],
  ...overrides,
});

describe('quantity and discount text', () => {
  it('accepts whole numbers 1 to 1,000,000, also in Bangla digits', () => {
    expect(parseQuantity('12')).toBe(12);
    expect(parseQuantity(' ১২ ')).toBe(12);
    expect(parseQuantity('0')).toBeNull();
    expect(parseQuantity('1000001')).toBeNull();
    expect(parseQuantity('2.5')).toBeNull();
    expect(parseQuantity('')).toBeNull();
  });

  it('turns a percentage into basis points, empty meaning none', () => {
    expect(parseDiscountBps('')).toBe(0);
    expect(parseDiscountBps('2.5')).toBe(250);
    expect(parseDiscountBps('100')).toBe(10_000);
    expect(parseDiscountBps('100.5')).toBeNull();
    expect(parseDiscountBps('1.234')).toBeNull();
  });
});

describe('checkDraft', () => {
  it('needs a retailer, a line and valid line values', () => {
    expect(checkDraft(newDraft())).toMatchObject({ ok: false, retailer: true, noLines: true });
    const check = checkDraft(
      filled({
        lines: [
          line(),
          line({ uid: 'u2', quantity: 'x' }),
          line({ uid: 'u3', discountPct: '101' }),
        ],
      }),
    );
    expect(check.ok).toBe(false);
    expect(check.lines).toEqual({ 1: 'quantity', 2: 'discount' });
    expect(checkDraft(filled()).ok).toBe(true);
  });

  it('keeps nothing worth saving for an empty draft', () => {
    expect(isBlankDraft(newDraft())).toBe(true);
    expect(isBlankDraft(filled())).toBe(false);
  });
});

describe('toCreateBody', () => {
  it('sends submit: true only when asked and the manual discount only for staff', () => {
    const draft = filled({ lines: [line({ discountPct: '2.5' })], note: ' hello ' });
    const staff = toCreateBody(draft, { submit: true, withDiscount: true });
    expect(staff).toEqual({
      retailerId: 'ret-1',
      note: 'hello',
      lines: [{ productId: 'prod-1', unitId: 'unit-2', quantity: 2, manualDiscountBps: 250 }],
      submit: true,
    });
    const other = toCreateBody(draft, { submit: false, withDiscount: false });
    expect(other.lines[0]).toEqual({ productId: 'prod-1', unitId: 'unit-2', quantity: 2 });
    expect('submit' in other).toBe(false);
  });
});

describe('one Idempotency-Key per draft', () => {
  beforeEach(() => {
    let counter = 0;
    vi.spyOn(crypto, 'randomUUID').mockImplementation(
      () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    );
  });

  it('keeps the key for the same body and takes a new one when the body changes', () => {
    const draft = filled();
    const body = toCreateBody(draft, { submit: true, withDiscount: true });
    const first = keyFor(draft, body);
    expect(first.idempotencyKey).toBe(draft.idempotencyKey);
    const again = keyFor(first, toCreateBody(first, { submit: true, withDiscount: true }));
    expect(again.idempotencyKey).toBe(draft.idempotencyKey);
    const changed = keyFor(
      again,
      toCreateBody({ ...again, note: 'new' }, { submit: true, withDiscount: true }),
    );
    expect(changed.idempotencyKey).not.toBe(draft.idempotencyKey);
  });

  it('keeps the key after an uncertain outcome and renews it after a definite answer', () => {
    const sent = keyFor(filled(), toCreateBody(filled(), { submit: false, withDiscount: true }));
    const network = ApiError.network(new Error('offline'));
    expect(settleDraft(sent, network)).toBe(sent);
    expect(settleDraft(sent, new ApiError(503, null, null))).toBe(sent);
    expect(settleDraft(sent, new ApiError(429, null, null))).toBe(sent);
    const refused = settleDraft(sent, new ApiError(422, null, null));
    expect(refused.idempotencyKey).not.toBe(sent.idempotencyKey);
    expect(refused.sentBody).toBeNull();
  });
});

describe('reduceDraft', () => {
  it('cuts quantities to the available stock and drops lines with nothing left', () => {
    const draft = filled({
      lines: [
        line({ quantity: '11' }),
        line({ uid: 'u2', productId: 'prod-2', name: 'Juice', unitId: 'unit-1', quantity: '5' }),
      ],
    });
    const result = reduceDraft(draft, [
      { index: 0, productId: 'prod-1', requestedBase: 264, availableBase: 200 },
      { index: 1, productId: 'prod-2', requestedBase: 5, availableBase: 0 },
    ]);
    expect(result.changed).toBe(true);
    expect(result.dropped).toBe(1);
    expect(result.draft.lines).toHaveLength(1);
    expect(result.draft.lines[0]?.quantity).toBe('8');
  });
});

describe('the draft store', () => {
  it('keeps a draft per key and forgets it when removed', async () => {
    const store = createMemoryDraftStore();
    const draft = filled();
    await store.save('tenant:user', draft);
    expect(await store.load('tenant:user')).toEqual(draft);
    expect(await store.load('tenant:other')).toBeUndefined();
    await store.remove('tenant:user');
    expect(await store.load('tenant:user')).toBeUndefined();
  });
});
