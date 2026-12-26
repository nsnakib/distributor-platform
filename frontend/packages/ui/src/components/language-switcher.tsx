import { Languages } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { changeLanguage, SUPPORTED_LANGUAGES, type Language } from '../i18n/setup';
import { cn } from '../lib/cn';

const NATIVE_NAMES: Record<Language, string> = { en: 'English', bn: 'বাংলা' };

/** Language switch available on every login screen and in the shell (UX 1.5). */
export function LanguageSwitcher({
  className,
  onChange,
  touch = false,
}: {
  className?: string;
  onChange?: (language: Language) => void;
  /** 44 px target for phone-first screens (portal). */
  touch?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Languages className="size-4 text-muted-foreground" aria-hidden="true" />
      <label htmlFor={id} className="sr-only">
        {t('common.language')}
      </label>
      <select
        id={id}
        value={i18n.resolvedLanguage ?? 'en'}
        onChange={(event) => {
          const language = event.target.value as Language;
          void changeLanguage(i18n, language);
          onChange?.(language);
        }}
        className={cn(
          'rounded-md border border-input bg-background px-2 text-sm',
          touch ? 'min-h-touch' : 'h-9 pointer-coarse:min-h-touch',
        )}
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
