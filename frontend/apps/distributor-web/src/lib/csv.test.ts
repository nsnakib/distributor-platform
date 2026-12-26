import { describe, expect, it } from 'vitest';
import { parseCsv, parseErrorReport } from './csv';

describe('parseCsv', () => {
  it('parses plain rows with LF and CRLF', () => {
    expect(parseCsv('a,b\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('handles quoted commas, doubled quotes and line breaks inside quotes', () => {
    expect(parseCsv('a,"x, y","say ""hi""","l1\nl2"\n')).toEqual([
      ['a', 'x, y', 'say "hi"', 'l1\nl2'],
    ]);
  });

  it('keeps empty fields and a final row without a line break', () => {
    expect(parseCsv('a,,c\n,,')).toEqual([
      ['a', '', 'c'],
      ['', '', ''],
    ]);
  });

  it('strips a UTF-8 BOM and ignores an empty input', () => {
    expect(parseCsv('\uFEFFa,b\n')).toEqual([['a', 'b']]);
    expect(parseCsv('')).toEqual([]);
  });

  it('keeps non-ASCII text', () => {
    expect(parseCsv('১,"পণ্য, কোড"\n')).toEqual([['১', 'পণ্য, কোড']]);
  });
});

describe('parseErrorReport', () => {
  it('maps the row, column, code and message columns by header name', () => {
    const csv =
      'row,column,code,message\n3,sku,DUPLICATE,"SKU ""A-1"" exists, twice"\n\n7,price,REQUIRED,Missing\n';
    expect(parseErrorReport(csv)).toEqual([
      { row: '3', column: 'sku', code: 'DUPLICATE', message: 'SKU "A-1" exists, twice' },
      { row: '7', column: 'price', code: 'REQUIRED', message: 'Missing' },
    ]);
  });

  it('falls back to column positions and tolerates short rows', () => {
    expect(parseErrorReport('a,b,c,d\n1,x\n')).toEqual([
      { row: '1', column: 'x', code: '', message: '' },
    ]);
    expect(parseErrorReport('')).toEqual([]);
  });
});
