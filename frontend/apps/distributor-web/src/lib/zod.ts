import { decimalToMinor, percentToBps } from '@distributor/ui';
import { z } from 'zod';

/** Text that parses as a non-negative amount with at most `exponent` decimals. */
export const moneyText = (exponent: number, { required = true } = {}) =>
  z
    .string()
    .trim()
    .refine((value) => (value === '' ? !required : decimalToMinor(value, exponent) !== null), {
      message: 'validation.money',
    });

/** Percentage with at most two decimals, 0–100 (basis points 0–10000). */
export const percentText = ({ required = true, min = 0, max = 10_000 } = {}) =>
  z
    .string()
    .trim()
    .refine(
      (value) => {
        if (value === '') return !required;
        const bps = percentToBps(value);
        return bps !== null && bps >= min && bps <= max;
      },
      { message: 'validation.percent' },
    );

/** Whole number text within [min, max]; empty allowed when not required. */
export const integerText = ({ required = true, min = 0, max = Number.MAX_SAFE_INTEGER } = {}) =>
  z
    .string()
    .trim()
    .refine(
      (value) => {
        if (value === '') return !required;
        if (!/^\d+$/.test(value)) return false;
        const number = Number(value);
        return number >= min && number <= max;
      },
      { message: 'validation.integer' },
    );

export const codeText = (max = 32) =>
  z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(max)
    .regex(/^[A-Za-z0-9._-]+$/, 'validation.code');

export const requiredText = (max = 200) => z.string().trim().min(1, 'validation.required').max(max);
