import { render, type RenderOptions } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { Toaster } from '../src/components/toaster';
import { createI18n, type Language } from '../src/i18n/setup';

export const renderWithI18n = async (
  ui: ReactElement,
  { language = 'en', ...options }: RenderOptions & { language?: Language } = {},
) => {
  const i18n = await createI18n({ messages: { en: {}, bn: {} }, language });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <I18nextProvider i18n={i18n}>
      {children}
      <Toaster />
    </I18nextProvider>
  );
  return { i18n, ...render(ui, { wrapper: Wrapper, ...options }) };
};
