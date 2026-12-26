import { createI18n } from '../src/i18n/setup';

/** One i18n instance shared by Storybook and the axe tests; stories switch it with the toolbar. */
export const storyI18n = await createI18n({ messages: { en: {}, bn: {} }, language: 'en' });
