import { useTranslation } from 'react-i18next';
import { useMe } from '../../auth/use-me';

/** "You", the person's name when it can be looked up, or a dash. */
export function PersonName({
  userId,
  names,
}: {
  userId: string | null | undefined;
  names: ReadonlyMap<string, string>;
}) {
  const { t } = useTranslation();
  const me = useMe();
  if (!userId) return <>—</>;
  if (me.data?.id === userId) return <>{t('stock.you')}</>;
  return <>{names.get(userId) ?? t('stock.someoneElse')}</>;
}
