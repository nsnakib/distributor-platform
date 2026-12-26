import type { Preview } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { Toaster } from '../src/components/toaster';
import '../src/styles/globals.css';
import { storyI18n } from './i18n';

const preview: Preview = {
  globalTypes: {
    locale: {
      description: 'Language (Bangla also switches the page to its text direction)',
      toolbar: {
        title: 'Language',
        icon: 'globe',
        items: [
          { value: 'en', title: 'English' },
          { value: 'bn', title: 'বাংলা' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { locale: 'en' },
  decorators: [
    (Story, context) => {
      const locale = typeof context.globals.locale === 'string' ? context.globals.locale : 'en';
      if (storyI18n.resolvedLanguage !== locale) void storyI18n.changeLanguage(locale);
      return (
        <I18nextProvider i18n={storyI18n}>
          <div className="p-4">
            <Story />
          </div>
          <Toaster />
        </I18nextProvider>
      );
    },
  ],
  parameters: {
    layout: 'fullscreen',
    controls: { expanded: true },
    // axe runs on every story; violations fail the check (CI runs the same stories in Vitest).
    a11y: { test: 'error' },
  },
};

export default preview;
