import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { createFormatters, type Formatters } from './format';

interface TenantFormatSettings {
  timeZone?: string | undefined;
  currency?: string | undefined;
  region?: string | undefined;
}

const FormatContext = createContext<TenantFormatSettings>({});

/** Provide tenant settings (from `GET /me` → `tenant`) to the formatters. */
export function FormatProvider({
  children,
  timeZone,
  currency,
  region,
}: TenantFormatSettings & { children: ReactNode }) {
  const value = useMemo(() => ({ timeZone, currency, region }), [timeZone, currency, region]);
  return <FormatContext.Provider value={value}>{children}</FormatContext.Provider>;
}

export const useFormatters = (): Formatters => {
  const { i18n } = useTranslation();
  const settings = useContext(FormatContext);
  const language = i18n.resolvedLanguage ?? 'en';
  return useMemo(
    () =>
      createFormatters({
        language,
        ...(settings.region ? { region: settings.region } : {}),
        ...(settings.timeZone ? { timeZone: settings.timeZone } : {}),
        ...(settings.currency ? { currency: settings.currency } : {}),
      }),
    [language, settings],
  );
};
