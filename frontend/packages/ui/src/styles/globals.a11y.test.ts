import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(import.meta.dirname, 'globals.css'), 'utf8');

/** FE-9.01: what the global stylesheet promises to people who ask for less motion or need focus rings. */
describe('global accessibility styles', () => {
  it('stops looping animations and smooth scrolling under prefers-reduced-motion', () => {
    const block =
      /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n {2}\}/.exec(css)?.[1] ?? '';
    expect(block).toContain('animation-duration: 0.01ms !important');
    expect(block).toContain('animation-iteration-count: 1 !important');
    expect(block).toContain('transition-duration: 0.01ms !important');
    expect(block).toContain('scroll-behavior: auto !important');
  });

  it('draws a visible focus ring for keyboard focus', () => {
    expect(css).toMatch(/:focus-visible\s*\{\s*outline: 2px solid var\(--color-ring\)/);
  });

  it('never uses a physical direction in the shared stylesheet', () => {
    expect(css).not.toMatch(/\b(margin|padding)-(left|right)\b|\btext-align:\s*(left|right)/);
  });
});
