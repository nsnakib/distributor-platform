import i18next, { type i18n as I18nInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { LiteIcu } from './lite-icu';
import enShared from './messages/en.json';
import {
  detectLanguage,
  LANGUAGE_STORAGE_KEY,
  mergeMessages,
  SUPPORTED_LANGUAGES,
  type Language,
  type Messages,
} from './language';

/**
 * Lean i18n for first-load-critical apps (retailer portal, 170 KB budget): English is bundled, the
 * Bangla catalogue (shared and app messages) is a separate chunk fetched only when it is needed.
 * Same keys and `<html lang dir>` behaviour as `createI18n`, with the small ICU subset of
 * `LiteIcu` (plurals and arguments) instead of the full MessageFormat engine.
 */
export interface CreateLazyI18nOptions {
  /** English app messages (bundled) and a loader for the Bangla ones (fetched on demand). */
  messages: { en: Messages; bn: () => Promise<Messages> };
  language?: Language;
}

type BanglaLoader = () => Promise<Messages>;

/**
 * The loader lives on the instance under a global symbol, so it is found even when two copies of
 * this module end up in one bundle (a shared WeakMap would not be).
 */
const LOADER = Symbol.for('distributor.lazyI18n.loadBangla');
const loaderOf = (instance: I18nInstance): BanglaLoader | undefined =>
  (instance as unknown as Record<symbol, BanglaLoader | undefined>)[LOADER];

const loadBangla = async (appMessages: () => Promise<Messages>): Promise<Messages> => {
  const [shared, app] = await Promise.all([import('./messages/bn.json'), appMessages()]);
  return mergeMessages(shared.default, app);
};

const applyDocumentLanguage = (instance: I18nInstance, language: string): void => {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language;
  document.documentElement.dir = instance.dir(language);
};

export const createLazyI18n = async ({ messages, language }: CreateLazyI18nOptions) => {
  const instance = i18next.createInstance();
  (instance as unknown as Record<symbol, BanglaLoader>)[LOADER] = messages.bn;
  instance.use(new LiteIcu()).use(initReactI18next);
  const lng = language ?? detectLanguage();
  const resources: Record<string, { translation: Messages }> = {
    en: { translation: mergeMessages(enShared, messages.en) },
  };
  if (lng === 'bn') resources.bn = { translation: await loadBangla(messages.bn) };
  await instance.init({
    resources,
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

/** Switch language, fetching the Bangla catalogue first when it is not loaded yet. */
export const changeLazyLanguage = async (
  instance: I18nInstance,
  language: Language,
): Promise<void> => {
  try {
    globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Storage can be blocked; the choice still applies to this tab.
  }
  const load = loaderOf(instance);
  if (language === 'bn' && load && !instance.hasResourceBundle('bn', 'translation')) {
    instance.addResourceBundle('bn', 'translation', await loadBangla(load), true, true);
  }
  await instance.changeLanguage(language);
};
