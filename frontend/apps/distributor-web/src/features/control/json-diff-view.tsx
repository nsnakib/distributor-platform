import { Badge } from '@distributor/ui';
import { Minus, Pencil, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { diffJson, showValue, type DiffKind } from './json-diff';

const KIND = {
  added: { variant: 'success', icon: Plus },
  removed: { variant: 'destructive', icon: Minus },
  changed: { variant: 'warning', icon: Pencil },
  unchanged: { variant: 'outline', icon: null },
} as const;

function Value({ present, value }: { present: boolean; value: unknown }) {
  if (!present) return <span className="text-muted-foreground">—</span>;
  return (
    <code dir="ltr" className="break-all rounded bg-muted px-1 py-0.5 text-xs">
      {showValue(value)}
    </code>
  );
}

/**
 * Before/after of one audit entry as a table of keys: added, removed and changed keys are listed
 * (each with an icon and a word, never colour alone); unchanged keys can be shown on request.
 */
export function JsonDiffView({ before, after }: { before: unknown; after: unknown }) {
  const { t } = useTranslation();
  const toggleId = useId();
  const [showUnchanged, setShowUnchanged] = useState(false);
  const all = diffJson(before, after);
  const rows = all.filter((row) => showUnchanged || row.kind !== 'unchanged');
  const hidden = all.length - all.filter((row) => row.kind !== 'unchanged').length;
  const label = (kind: DiffKind) => t(`control.diff.${kind}`);

  return (
    <div className="grid gap-2">
      {all.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('control.diff.noData')}</p>
      ) : (
        <>
          {hidden > 0 ? (
            <div className="flex items-center gap-2">
              <input
                id={toggleId}
                type="checkbox"
                className="size-4"
                checked={showUnchanged}
                onChange={(event) => setShowUnchanged(event.target.checked)}
              />
              <label htmlFor={toggleId} className="text-sm">
                {t('control.diff.showUnchanged', { count: hidden })}
              </label>
            </div>
          ) : null}
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('control.diff.noChanges')}</p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <caption className="sr-only">{t('control.diff.caption')}</caption>
                <thead className="bg-muted/50 text-start">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {t('control.diff.key')}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {t('control.diff.change')}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {t('control.diff.before')}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {t('control.diff.after')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const style = KIND[row.kind];
                    return (
                      <tr key={row.path} className="border-t align-top" data-kind={row.kind}>
                        <th
                          scope="row"
                          className="px-3 py-2 text-start font-mono text-xs"
                          dir="ltr"
                        >
                          {row.path}
                        </th>
                        <td className="px-3 py-2">
                          <Badge variant={style.variant}>
                            {style.icon ? <style.icon aria-hidden="true" /> : null}
                            {label(row.kind)}
                          </Badge>
                        </td>
                        <td className="px-3 py-2">
                          <Value present={row.kind !== 'added'} value={row.before} />
                        </td>
                        <td className="px-3 py-2">
                          <Value present={row.kind !== 'removed'} value={row.after} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
