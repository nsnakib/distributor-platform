import { changeLazyLanguage, SUPPORTED_LANGUAGES, type Language } from '@distributor/ui/i18n';
import { Languages } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

const NATIVE_NAMES: Record<Language, string> = { en: 'English', bn: 'বাংলা' };

/** English / Bangla (the Bangla catalogue is fetched when first chosen). */
export function LanguageToggle() {
  const { t, i18n } = useTranslation();
  const id = useId();
  return (
    <div className="flex items-center gap-1.5">
      <Languages className="size-4 text-muted-foreground" aria-hidden="true" />
      <label htmlFor={id} className="sr-only">
        {t('common.language')}
      </label>
      <select
        id={id}
        value={i18n.resolvedLanguage ?? 'en'}
        onChange={(event) => void changeLazyLanguage(i18n, event.target.value as Language)}
        className="min-h-touch rounded-md border border-input bg-background px-2 text-sm"
      >
        {SUPPORTED_LANGUAGES.map((language) => (
          <option key={language} value={language} lang={language}>
            {NATIVE_NAMES[language]}
          </option>
        ))}
      </select>
    </div>
  );
}
