import type { Messages } from '@distributor/ui/i18n';
import en from './en.json';

/** English is bundled; Bangla is a separate chunk loaded only for Bangla readers. */
export const appMessages: { en: Messages; bn: () => Promise<Messages> } = {
  en,
  bn: async () => (await import('./bn.json')).default,
};
