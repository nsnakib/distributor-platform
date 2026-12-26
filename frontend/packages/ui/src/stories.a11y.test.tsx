import { composeStories, setProjectAnnotations } from '@storybook/react-vite';
import { render } from '@testing-library/react';
import { axe } from 'vitest-axe';
import * as axeMatchers from 'vitest-axe/matchers';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ComponentType } from 'react';
import preview from '../.storybook/preview';
import { storyI18n } from '../.storybook/i18n';

/**
 * FE-2.02 accessibility gate: every story of every shared pattern is rendered in English and in
 * Bangla (RTL-ready) and must have no axe violations. The stories are the same ones Storybook
 * shows with the addon-a11y panel (`pnpm storybook`). Colour contrast needs a real browser and is
 * checked there by the addon; everything structural (names, roles, labels, ARIA, headings,
 * dialog semantics) is checked here, in CI, without downloading a browser.
 */
expect.extend(axeMatchers);

beforeAll(() => {
  setProjectAnnotations([preview]);
});

type StoryModule = Parameters<typeof composeStories>[0];
const modules = import.meta.glob<StoryModule>('./**/*.stories.tsx', { eager: true });

describe.each(Object.entries(modules))('%s', (_path, module) => {
  const stories = composeStories(module) as Record<string, ComponentType>;
  describe.each(['en', 'bn'] as const)('in %s', (language) => {
    it.each(Object.entries(stories))('story %s has no axe violations', async (_name, Story) => {
      await storyI18n.changeLanguage(language);
      const { baseElement } = render(<Story />);
      const results = await axe(baseElement, {
        rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
      });
      expect(results).toHaveNoViolations();
    });
  });
});

describe('the axe gate itself', () => {
  it('fails on an unlabelled button and an unlabelled input', async () => {
    const { baseElement } = render(
      <div>
        <button type="button" />
        <input />
      </div>,
    );
    const results = await axe(baseElement, { rules: { region: { enabled: false } } });
    expect(results.violations.map((violation) => violation.id)).toEqual(
      expect.arrayContaining(['button-name', 'label']),
    );
  });
});
