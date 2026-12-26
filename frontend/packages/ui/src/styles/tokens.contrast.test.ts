import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * FE-9.01: WCAG contrast of the design tokens, computed from tokens.css itself (jsdom cannot
 * compute colours, so axe's `color-contrast` rule never runs in the unit tests). Text needs 4.5:1,
 * borders of fields and focus rings 3:1 (WCAG 1.4.3, 1.4.11). Light and dark themes.
 */
const css = readFileSync(resolve(import.meta.dirname, 'tokens.css'), 'utf8');

const variables = (selector: string): Record<string, string> => {
  const body = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(
    css,
  )?.[1];
  if (!body) throw new Error(`No ${selector} block in tokens.css`);
  return Object.fromEntries(
    [...body.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map((match): [string, string] => [
      match[1]!,
      match[2]!.trim(),
    ]),
  );
};
const light = variables(':root');
const dark = { ...light, ...variables('.dark') };

type Rgb = [number, number, number];

const resolveVar = (theme: Record<string, string>, name: string): string => {
  const value = theme[name];
  if (!value) throw new Error(`Token --${name} is missing`);
  const reference = /^var\(--([a-z-]+)\)$/.exec(value);
  return reference ? resolveVar(theme, reference[1]!) : value;
};

/** OKLCH to linear sRGB (Björn Ottosson's matrices), clipped to the gamut. */
const linear = (theme: Record<string, string>, name: string): Rgb => {
  const match = /^oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)$/.exec(resolveVar(theme, name));
  if (!match) throw new Error(`--${name} is not an oklch() colour`);
  const [lightness, chroma, hue] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (value: number) => Math.min(1, Math.max(0, value));
  return [
    clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
};

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const ratio = (a: Rgb, b: Rgb): number => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
};
const mix = (top: Rgb, bottom: Rgb, alpha: number): Rgb =>
  top.map((channel, index) => channel * alpha + bottom[index]! * (1 - alpha)) as Rgb;

/** [foreground token, background token, minimum ratio]. */
const PAIRS: [string, string, number][] = [
  ...['background', 'card', 'popover', 'muted', 'secondary', 'accent', 'sidebar'].map(
    (surface): [string, string, number] => ['foreground', surface, 4.5],
  ),
  ...['background', 'card', 'muted', 'secondary', 'accent', 'sidebar'].map(
    (surface): [string, string, number] => ['muted-foreground', surface, 4.5],
  ),
  ['primary-foreground', 'primary', 4.5],
  ['primary', 'background', 4.5],
  ['primary', 'card', 4.5],
  ['secondary-foreground', 'secondary', 4.5],
  ['accent-foreground', 'accent', 4.5],
  ['destructive-foreground', 'destructive', 4.5],
  ['destructive', 'background', 4.5],
  ['destructive', 'card', 4.5],
  ['success-foreground', 'success', 4.5],
  ['warning-foreground', 'warning', 4.5],
  ['info-foreground', 'info', 4.5],
  // Field borders, outline buttons and checkbox outlines (WCAG 1.4.11) and the focus ring.
  ...['background', 'card', 'muted', 'secondary'].map((surface): [string, string, number] => [
    'input',
    surface,
    3,
  ]),
  ['ring', 'background', 3],
  ['ring', 'card', 3],
];

describe.each([
  ['light', light],
  ['dark', dark],
])('%s theme tokens (FE-9.01)', (_name, theme) => {
  it.each(PAIRS)('--%s on --%s is at least %s:1', (foreground, background, minimum) => {
    expect(ratio(linear(theme, foreground), linear(theme, background))).toBeGreaterThanOrEqual(
      minimum,
    );
  });

  it('keeps status text readable on the tinted alert backgrounds (5% tint, 10% for warning)', () => {
    const page = linear(theme, 'background');
    for (const tone of ['info', 'destructive', 'success'] as const) {
      const tint = mix(linear(theme, tone), page, 0.05);
      expect(ratio(linear(theme, 'muted-foreground'), tint), `${tone} body`).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(ratio(linear(theme, tone), tint), `${tone} icon`).toBeGreaterThanOrEqual(3);
    }
    const warning = mix(linear(theme, 'warning'), page, 0.1);
    expect(ratio(linear(theme, 'muted-foreground'), warning)).toBeGreaterThanOrEqual(4.5);
  });
});
