import { FilterSelect } from '@distributor/ui';
import { useTranslation } from 'react-i18next';

/** "Show archived" as a filter: empty = active rows only, `true` = `includeArchived=true`. */
export function ArchivedFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <FilterSelect
      label={t('master.archivedFilter')}
      value={value}
      onChange={onChange}
      allLabel={t('master.archivedHide')}
      options={[{ value: 'true', label: t('master.archivedShow') }]}
    />
  );
}
