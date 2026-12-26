import { describe, expect, it } from 'vitest';
import { colaLine, freeColaLine } from '../../../test/delivery-fixtures';
import {
  initialDraft,
  lineBalance,
  optimisticStatus,
  stepField,
  toConfirmPayload,
  unbalancedLines,
  withField,
} from './confirm-logic';

const line = colaLine();

describe('delivered + short + refused must equal what was loaded (FE-6.02)', () => {
  it('starts with everything delivered, which adds up', () => {
    const draft = initialDraft(line);
    expect(draft).toMatchObject({ delivered: '48', short: '0', refused: '0' });
    expect(lineBalance(line, draft)).toEqual({ sum: 48, difference: 0, ok: true });
  });

  it('reports how many are still to account for, or too many', () => {
    expect(lineBalance(line, { ...initialDraft(line), delivered: '40' })).toMatchObject({
      sum: 40,
      difference: 8,
      ok: false,
    });
    expect(lineBalance(line, { ...initialDraft(line), refused: '2' })).toMatchObject({
      sum: 50,
      difference: -2,
      ok: false,
    });
  });

  it('is not ok while a field is empty or not a whole number', () => {
    expect(lineBalance(line, { ...initialDraft(line), short: '' }).ok).toBe(false);
    expect(lineBalance(line, { ...initialDraft(line), short: '1.5' }).sum).toBeNull();
    expect(lineBalance(line, { ...initialDraft(line), refused: 'x' }).ok).toBe(false);
  });

  it('lets short or refused take their part from delivered, so a shortage is one entry', () => {
    let draft = withField(line, initialDraft(line), 'short', '12');
    expect(draft).toMatchObject({ delivered: '36', short: '12' });
    draft = withField(line, draft, 'refused', '6');
    expect(draft).toMatchObject({ delivered: '30', short: '12', refused: '6' });
    expect(lineBalance(line, draft).ok).toBe(true);
    // Editing delivered by hand leaves the others alone and can break the sum.
    draft = withField(line, draft, 'delivered', '31');
    expect(lineBalance(line, draft).ok).toBe(false);
  });

  it('steps within 0 and the loaded quantity', () => {
    const draft = initialDraft(line);
    expect(stepField(line, draft, 'delivered', 1).delivered).toBe('48');
    expect(stepField(line, draft, 'short', -1).short).toBe('0');
    expect(stepField(line, draft, 'short', 1)).toMatchObject({ short: '1', delivered: '47' });
  });

  it('names the lines that do not add up and ignores free lines', () => {
    const lines = [line, colaLine({ orderLineId: 'line-9', quantityBase: 10 }), freeColaLine()];
    expect(
      unbalancedLines(lines, { 'line-9': { ...initialDraft(lines[1]!), delivered: '9' } }),
    ).toEqual(['line-9']);
  });

  it('sends free lines as loaded and the server decides their delivered quantity', () => {
    const lines = [line, freeColaLine()];
    const drafts = { 'line-1': withField(line, initialDraft(line), 'short', '12') };
    const payload = toConfirmPayload(lines, drafts, '  Rahim  ');
    expect(payload).toEqual({
      receivedBy: 'Rahim',
      lines: [
        { orderLineId: 'line-1', deliveredBase: 36, shortBase: 12, refusedBase: 0 },
        { orderLineId: 'line-2', deliveredBase: 4, shortBase: 0, refusedBase: 0 },
      ],
    });
    expect(optimisticStatus(payload, lines)).toBe('PARTIALLY_DELIVERED');
    expect(optimisticStatus(toConfirmPayload(lines, {}, ''), lines)).toBe('DELIVERED');
  });
});
