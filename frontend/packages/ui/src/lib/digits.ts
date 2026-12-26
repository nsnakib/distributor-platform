const BENGALI_ZERO = 0x09e6;

/** Accept Bengali digits (০–৯) in numeric inputs and normalise them to Latin (UX 8.2). */
export const normalizeDigits = (value: string): string =>
  value.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - BENGALI_ZERO));

/** E.164: + then 8–15 digits, first digit not 0 (API design 5.11). */
export const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

export const normalizePhone = (value: string): string =>
  normalizeDigits(value).replace(/[\s()-]/g, '');
