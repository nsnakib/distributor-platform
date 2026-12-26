import { describe, expect, it } from 'vitest';
import {
  bpsToPercent,
  currencyExponent,
  decimalToMinor,
  minorToDecimal,
  percentToBps,
} from './decimal';

describe('currencyExponent', () => {
  it.each([
    ['BDT', 2],
    ['USD', 2],
    ['JPY', 0],
    ['KWD', 3],
  ])('%s has %i decimals', (currency, exponent) => {
    expect(currencyExponent(currency)).toBe(exponent);
  });

  it('falls back to 2 for an unknown currency code', () => {
    expect(currencyExponent('??')).toBe(2);
  });
});

describe('minorToDecimal', () => {
  it.each([
    [125050, 2, '1250.50'],
    [5, 2, '0.05'],
    [0, 2, '0.00'],
    [100, 2, '1.00'],
    [-310, 2, '-3.10'],
    [1250, 0, '1250'],
    [0, 0, '0'],
    [1, 3, '0.001'],
    [12345, 3, '12.345'],
    [1000, 3, '1.000'],
    [Number.MAX_SAFE_INTEGER, 2, '90071992547409.91'],
  ])('%i with exponent %i is %s', (minor, exponent, text) => {
    expect(minorToDecimal(minor, exponent)).toBe(text);
  });
});

describe('decimalToMinor', () => {
  it.each([
    // BDT, exponent 2
    ['1250.50', 2, 125050],
    ['1250.5', 2, 125050],
    ['1250', 2, 125000],
    ['0.05', 2, 5],
    ['.5', 2, 50],
    ['5.', 2, 500],
    ['0', 2, 0],
    ['19.99', 2, 1999],
    ['1,250.50', 2, 125050],
    [' 1 250.50 ', 2, 125050],
    ['5.000', 2, 500],
    ['১২৫০.৫০', 2, 125050],
    // JPY, exponent 0
    ['1250', 0, 1250],
    ['0', 0, 0],
    ['1250.0', 0, 1250],
    // KWD, exponent 3
    ['1.5', 3, 1500],
    ['0.001', 3, 1],
    ['12.345', 3, 12345],
  ])('"%s" with exponent %i is %i', (text, exponent, minor) => {
    expect(decimalToMinor(text, exponent)).toBe(minor);
  });

  it.each([
    ['', 2],
    ['.', 2],
    ['abc', 2],
    ['-1', 2],
    ['1.2.3', 2],
    ['1e3', 2],
    ['12.345', 2],
    ['0.5', 0],
    ['1.0005', 3],
    ['90071992547409.92', 2],
  ])('rejects "%s" with exponent %i', (text, exponent) => {
    expect(decimalToMinor(text, exponent)).toBeNull();
  });

  it('is exact where floating point is not (19.99 * 100, 1.005 * 1000, 0.07 * 100)', () => {
    expect(19.99 * 100).not.toBe(1999);
    expect(decimalToMinor('19.99', 2)).toBe(1999);
    expect(decimalToMinor('1.005', 3)).toBe(1005);
    expect(decimalToMinor('0.07', 2)).toBe(7);
    expect(decimalToMinor('0.29', 2)).toBe(29);
  });

  it('round-trips every price from 0.00 to 100.00 in BDT', () => {
    for (let minor = 0; minor <= 10_000; minor += 1) {
      expect(decimalToMinor(minorToDecimal(minor, 2), 2)).toBe(minor);
    }
  });

  it('round-trips with exponents 0 and 3', () => {
    for (const minor of [0, 1, 9, 10, 999, 1000, 123456789]) {
      expect(decimalToMinor(minorToDecimal(minor, 0), 0)).toBe(minor);
      expect(decimalToMinor(minorToDecimal(minor, 3), 3)).toBe(minor);
    }
  });
});

describe('basis points', () => {
  it.each([
    [500, '5.00'],
    [5, '0.05'],
    [0, '0.00'],
    [10000, '100.00'],
    [1250, '12.50'],
    [1, '0.01'],
  ])('%i bps is %s %%', (bps, text) => {
    expect(bpsToPercent(bps)).toBe(text);
    expect(percentToBps(text)).toBe(bps);
  });

  it.each([
    ['5', 500],
    ['5%', 500],
    ['12.5', 1250],
    ['0.01', 1],
    ['৫.৫', 550],
    ['100', 10000],
  ])('"%s" is %i bps', (text, bps) => {
    expect(percentToBps(text)).toBe(bps);
  });

  it('rejects more than two decimals, negatives and text', () => {
    expect(percentToBps('5.005')).toBeNull();
    expect(percentToBps('-1')).toBeNull();
    expect(percentToBps('five')).toBeNull();
    expect(percentToBps('')).toBeNull();
  });
});
