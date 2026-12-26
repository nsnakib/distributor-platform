import i18next, { type i18n as I18nInstance } from 'i18next';
import ICU from 'i18next-icu';
import { initReactI18next } from 'react-i18next';
import bnShared from './messages/bn.json';
import enShared from './messages/en.json';
import {
  detectLanguage,
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  type Language,
  type Messages,
  mergeMessages,
} from './language';

export {
  detectLanguage,
  isLanguage,
  mergeMessages,
  SUPPORTED_LANGUAGES,
  type Language,
  type Messages,
} from './language';

const applyDocumentLanguage = (instance: I18nInstance, language: string): void => {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language;
  document.documentElement.dir = instance.dir(language);
};

export interface CreateI18nOptions {
  messages: { en: Messages; bn: Messages };
  language?: Language;
}

/** i18next with ICU MessageFormat (UX 8.1), shared + app messages, `<html lang dir>` kept in sync. */
export const createI18n = async ({ messages, language }: CreateI18nOptions) => {
  const instance = i18next.createInstance();
  instance.use(new ICU()).use(initReactI18next);
  const lng = language ?? detectLanguage();
  await instance.init({
    resources: {
      en: { translation: mergeMessages(enShared, messages.en) },
      bn: { translation: mergeMessages(bnShared, messages.bn) },
    },
    lng,
    fallbackLng: 'en',
    supportedLngs: [...SUPPORTED_LANGUAGES],
    interpolation: { escapeValue: false },
    returnNull: false,
    react: { useSuspense: false },
  });
  applyDocumentLanguage(instance, lng);
  instance.on('languageChanged', (next: string) => applyDocumentLanguage(instance, next));
  return instance;
};

export const changeLanguage = async (instance: I18nInstance, language: Language): Promise<void> => {
  try {
    globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Storage can be blocked; the choice still applies to this tab.
  }
  await instance.changeLanguage(language);
};

export const sharedMessages = { en: enShared as Messages, bn: bnShared as Messages };
