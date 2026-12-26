import {
  currencyExponent,
  decimalToMinor,
  minorToDecimal,
  percentToBps,
  bpsToPercent,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useMemo } from 'react';
import { useMe } from '../auth/use-me';

/**
 * Money of the tenant's currency: display with Intl, edit as an exact decimal (the exponent comes
 * from the currency: BDT 2, JPY 0, KWD 3) and send as integer minor units.
 */
export const useTenantMoney = () => {
  const me = useMe();
  const formatters = useFormatters();
  const currency = me.data?.tenant.currency;
  return useMemo(() => {
    const exponent = currency ? currencyExponent(currency) : 2;
    return {
      currency,
      exponent,
      /** Localised display, e.g. ৳1,250.50. */
      format: (minor: number) => (currency ? formatters.money(minor, currency) : String(minor)),
      /** Editable text: 125050 → "1250.50". */
      toText: (minor: number | null | undefined) =>
        minor === null || minor === undefined ? '' : minorToDecimal(minor, exponent),
      /** Parsed minor units, `null` when invalid. */
      fromText: (text: string) => decimalToMinor(text, exponent),
      percentToText: (bps: number | null | undefined) =>
        bps === null || bps === undefined ? '' : bpsToPercent(bps),
      percentFromText: (text: string) => percentToBps(text),
    };
  }, [currency, formatters]);
};
