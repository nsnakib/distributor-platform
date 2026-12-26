/**
 * A small ICU MessageFormat subset as an i18next `i18nFormat` plugin, for first-load-critical
 * apps (the full parser is ~13 KB gzipped, the retailer portal's whole budget margin).
 *
 * Supported: `{name}`, `{n, plural, =0 {..} one {..} other {..}}` with `#`, nesting of arguments
 * inside branches, and ICU apostrophe quoting (`''` is `'`; `'{'` quotes a brace). Messages that
 * use anything else (select, number/date styles, tags) must use `createI18n` instead; the parity
 * test against `intl-messageformat` covers every shared message.
 */
type Values = Record<string, unknown>;

class Parser {
  private index = 0;

  constructor(
    private readonly source: string,
    private readonly values: Values,
    private readonly locale: string,
  ) {}

  /** Text up to `}` (when nested) or the end, with arguments replaced. */
  parse(pluralValue?: number, nested = false): string {
    let out = '';
    while (this.index < this.source.length) {
      const char = this.source[this.index]!;
      if (char === '}' && nested) return out;
      if (char === '{') {
        this.index += 1;
        out += this.argument();
      } else if (char === "'") {
        const next = this.source[this.index + 1];
        if (next === "'") {
          out += "'";
          this.index += 2;
        } else if (next === '{' || next === '}') {
          const end = this.source.indexOf("'", this.index + 1);
          const stop = end === -1 ? this.source.length : end;
          out += this.source.slice(this.index + 1, stop);
          this.index = end === -1 ? stop : stop + 1;
        } else {
          out += char;
          this.index += 1;
        }
      } else if (char === '#' && pluralValue !== undefined) {
        out += new Intl.NumberFormat(this.locale).format(pluralValue);
        this.index += 1;
      } else {
        out += char;
        this.index += 1;
      }
    }
    return out;
  }

  private argument(): string {
    const start = this.index;
    let depth = 1;
    // Name, then optionally `, plural, branches`, up to the matching brace.
    while (this.index < this.source.length && depth > 0) {
      const char = this.source[this.index];
      if (char === '{') depth += 1;
      else if (char === '}') depth -= 1;
      this.index += 1;
    }
    const inner = this.source.slice(start, this.index - 1);
    const comma = inner.indexOf(',');
    if (comma === -1) {
      const value = this.values[inner.trim()];
      return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : '';
    }
    const name = inner.slice(0, comma).trim();
    const rest = inner.slice(comma + 1);
    const kind = rest.slice(0, rest.indexOf(',')).trim();
    if (kind !== 'plural') throw new Error(`Unsupported ICU argument type: ${kind}`);
    return this.plural(Number(this.values[name]), rest.slice(rest.indexOf(',') + 1));
  }

  private plural(value: number, branchesSource: string): string {
    const branches = new Map<string, string>();
    const pattern = /\s*(=\d+|[a-z]+)\s*\{/y;
    let at = 0;
    for (;;) {
      pattern.lastIndex = at;
      const match = pattern.exec(branchesSource);
      if (!match) break;
      let depth = 1;
      let end = pattern.lastIndex;
      while (end < branchesSource.length && depth > 0) {
        const char = branchesSource[end];
        if (char === '{') depth += 1;
        else if (char === '}') depth -= 1;
        end += 1;
      }
      branches.set(match[1]!, branchesSource.slice(pattern.lastIndex, end - 1));
      at = end;
    }
    const category = new Intl.PluralRules(this.locale).select(value);
    const chosen = branches.get(`=${value}`) ?? branches.get(category) ?? branches.get('other');
    if (chosen === undefined) throw new Error('Plural without an "other" branch');
    return new Parser(chosen, this.values, this.locale).parse(value);
  }
}

export const formatLiteIcu = (message: string, values: Values, locale: string): string =>
  message.includes('{') || message.includes("'")
    ? new Parser(message, values, locale).parse()
    : message;

/** i18next `i18nFormat` module: `instance.use(new LiteIcu())`. */
export class LiteIcu {
  readonly type = 'i18nFormat';

  init(): void {
    // Nothing to configure.
  }

  parse(res: unknown, options: Values | undefined, lng: string): unknown {
    if (typeof res !== 'string') return res;
    try {
      return formatLiteIcu(res, options ?? {}, lng);
    } catch {
      return res;
    }
  }

  addLookupKeys(finalKeys: string[]): string[] {
    return finalKeys;
  }
}
