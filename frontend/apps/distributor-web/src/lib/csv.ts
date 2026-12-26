/**
 * Minimal RFC 4180 CSV parser for the import error report: quoted fields, doubled quotes, commas
 * and line breaks inside quotes, CRLF or LF row ends, optional UTF-8 BOM. Returns rows of strings.
 */
export const parseCsv = (input: string): string[][] => {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let fieldStarted = false;

  const endField = () => {
    row.push(field);
    field = '';
    fieldStarted = false;
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (quoted) {
      if (char === '"') {
        if (text.charAt(index + 1) === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && !fieldStarted) {
      quoted = true;
      fieldStarted = true;
    } else if (char === ',') {
      endField();
    } else if (char === '\r') {
      if (text.charAt(index + 1) === '\n') index += 1;
      endRow();
    } else if (char === '\n') {
      endRow();
    } else {
      field += char;
      fieldStarted = true;
    }
  }
  // A final row without a trailing line break; a trailing break adds no empty row.
  if (fieldStarted || field !== '' || row.length > 0) endRow();
  return rows;
};

export interface ReportRow {
  row: string;
  column: string;
  code: string;
  message: string;
}

/** The error report is `row,column,code,message` with a header row. */
export const parseErrorReport = (csv: string): ReportRow[] => {
  const [header, ...body] = parseCsv(csv);
  if (!header) return [];
  const names = header.map((name) => name.trim().toLowerCase());
  const at = (name: string, fallback: number) => {
    const found = names.indexOf(name);
    return found >= 0 ? found : fallback;
  };
  const [row, column, code, message] = [
    at('row', 0),
    at('column', 1),
    at('code', 2),
    at('message', 3),
  ];
  return body
    .filter((cells) => cells.some((cell) => cell.trim() !== ''))
    .map((cells) => ({
      row: cells[row] ?? '',
      column: cells[column] ?? '',
      code: cells[code] ?? '',
      message: cells[message] ?? '',
    }));
};
