import { normalizeDigits } from './digits';

/**
 * Exact conversion between what people type (decimal text) and what the API stores (integers):
 * money in minor units (`priceMinor`, `creditLimitMinor`) and percentages in basis points
 * (`rateBps`, `percentBps`: 500 = 5.00 %). Everything is string and BigInt arithmetic, never
 * floating point, so 19.99 can never become 1998 (API design 5.11).
 */

/** Digits after the decimal point for a currency: BDT 2, JPY 0, KWD 3 (ISO 4217 via Intl). */
export const currencyExponent = (currency: string): number => {
  try {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits;
    return digits ?? 2;
  } catch {
    return 2;
  }
};

/** Basis points have two decimals as a percentage: 1 bp = 0.01 %. */
export const PERCENT_EXPONENT = 2;

/**
 * Integer in minor units → plain decimal text with exactly `exponent` decimals ("1250.50",
 * "0.05", "-3.100"). Not locale formatted: use it as the value of an input, and
 * `useFormatters().money` for display.
 */
export const minorToDecimal = (minor: number | bigint, exponent: number): string => {
  const value = BigInt(minor);
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString();
  if (exponent <= 0) return `${negative ? '-' : ''}${digits}`;
  const padded = digits.padStart(exponent + 1, '0');
  const whole = padded.slice(0, padded.length - exponent);
  const fraction = padded.slice(padded.length - exponent);
  return `${negative ? '-' : ''}${whole}.${fraction}`;
};

const DECIMAL_PATTERN = /^(\d*)(?:\.(\d*))?$/;

/**
 * Decimal text → integer in minor units, or `null` when it is not a valid non-negative amount.
 * Accepts Latin and Bengali digits, a `.` decimal separator, and `,` or spaces as grouping.
 * More decimals than `exponent` are rejected (never silently rounded). Values above
 * `Number.MAX_SAFE_INTEGER` are rejected.
 */
export const decimalToMinor = (text: string, exponent: number): number | null => {
  const cleaned = normalizeDigits(text).trim().replace(/[,\s]/g, '');
  const match = DECIMAL_PATTERN.exec(cleaned);
  if (!match || cleaned === '' || cleaned === '.') return null;
  const whole = (match[1] ?? '').padStart(1, '0'); // ".5" has an empty whole part
  const fraction = match[2] ?? '';
  if (fraction.length > Math.max(exponent, 0)) {
    // Trailing zeros beyond the exponent are harmless ("5.000" for an exponent of 2).
    if (!/^0*$/.test(fraction.slice(exponent))) return null;
  }
  const scaled = BigInt(whole + fraction.slice(0, exponent).padEnd(exponent, '0'));
  if (scaled > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(scaled);
};

/** Basis points → percentage text with two decimals: 500 → "5.00", 5 → "0.05". */
export const bpsToPercent = (bps: number): string => minorToDecimal(bps, PERCENT_EXPONENT);

/** Percentage text → basis points: "5" → 500, "12.5" → 1250; `null` for more than two decimals. */
export const percentToBps = (text: string): number | null =>
  decimalToMinor(text.replace(/%/g, ''), PERCENT_EXPONENT);
