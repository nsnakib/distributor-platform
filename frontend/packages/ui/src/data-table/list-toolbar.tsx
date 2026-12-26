import { Search } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/button';
import { Input, NativeSelect } from '../components/input';
import { Label } from '../components/label';

export interface ListToolbarProps {
  /** Omit `onSearch` for lists without a search parameter (no search box is shown). */
  searchLabel?: string;
  /** Applied search text (from the URL). */
  q?: string;
  onSearch?: (q: string) => void;
  hasFilters: boolean;
  onClear: () => void;
  /** Filter controls (`FilterSelect`, checkboxes). */
  children?: ReactNode;
}

/** Search box plus filters above a DataTable. Search applies on Enter or the search button. */
export function ListToolbar({
  searchLabel,
  q = '',
  onSearch,
  hasFilters,
  onClear,
  children,
}: ListToolbarProps) {
  const { t } = useTranslation();
  const id = useId();
  const [draft, setDraft] = useState(q);
  const [applied, setApplied] = useState(q);
  // Follow the URL when it changes elsewhere (Clear all, back button).
  if (applied !== q) {
    setApplied(q);
    setDraft(q);
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch?.(draft.trim());
  };
  return (
    <div className="mb-4 flex flex-wrap items-end gap-3" role="search">
      {onSearch ? (
        <form onSubmit={submit} className="grid min-w-56 flex-1 gap-1.5">
          <Label htmlFor={id}>{searchLabel ?? ''}</Label>
          <div className="flex gap-2">
            <Input
              id={id}
              type="search"
              maxLength={100}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <Button type="submit" variant="outline" size="icon" aria-label={t('common.search')}>
              <Search aria-hidden="true" />
            </Button>
          </div>
        </form>
      ) : null}
      {children}
      {hasFilters ? (
        <Button
          variant="ghost"
          onClick={() => {
            setDraft('');
            onClear();
          }}
        >
          {t('common.clearFilters')}
        </Button>
      ) : null}
    </div>
  );
}

export interface FilterSelectProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  /** Label of the "no filter" option (default: All). */
  allLabel?: string;
}

/** One filter as a labelled native select (phone friendly). */
export function FilterSelect({ label, value, onChange, options, allLabel }: FilterSelectProps) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{allLabel ?? t('common.all')}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
