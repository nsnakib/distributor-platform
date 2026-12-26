/** Language helpers without the message catalogues (the lean portal bundle imports only these). */
export const SUPPORTED_LANGUAGES = ['en', 'bn'] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
export type Messages = Record<string, unknown>;

export const LANGUAGE_STORAGE_KEY = 'dp.language';

export const isLanguage = (value: unknown): value is Language =>
  typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);

const isPlainObject = (value: unknown): value is Messages =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Deep-merge app messages over the shared catalogue. */
export const mergeMessages = (base: Messages, extra: Messages): Messages => {
  const result: Messages = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    const current = result[key];
    result[key] =
      isPlainObject(current) && isPlainObject(value) ? mergeMessages(current, value) : value;
  }
  return result;
};

/** Saved choice, then the browser preference, then the fallback (tenant locale, else English). */
export const detectLanguage = (fallback: Language = 'en'): Language => {
  try {
    const stored = globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY);
    if (isLanguage(stored)) return stored;
  } catch {
    // Storage can be blocked; ignore.
  }
  const preferred = globalThis.navigator?.languages ?? [];
  if (preferred.some((language) => language.toLowerCase().startsWith('bn'))) return 'bn';
  return fallback;
};
