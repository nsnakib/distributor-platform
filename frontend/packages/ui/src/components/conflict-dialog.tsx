import { AlertDialog } from 'radix-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useFocusReturn } from '../lib/focus-return';
import { Button } from './button';

export interface ConflictChange {
  /** Stable key, usually the field name. */
  id: string;
  /** Field label shown to the user. */
  label: ReactNode;
  /** What the user typed. */
  mine: ReactNode;
  /** What is saved now (`undefined` while it could not be loaded). */
  latest?: ReactNode;
  /** The other person changed this field as well, so the two edits collide. */
  collides?: boolean;
}

export interface ConflictDialogProps {
  open: boolean;
  changes: readonly ConflictChange[];
  /** Throw away my edits and show what is saved now. */
  onReload: () => void;
  /** Keep my edits: they stay in the form, based on the latest version, to review and save again. */
  onKeepMine: () => void;
  busy?: boolean;
}

/**
 * FE-2.04: the 412 VERSION_CONFLICT prompt shown by every edit form (UX 8.5). It lists the fields
 * the user changed next to the saved values, and offers "Reload latest" or "Keep my edits". It
 * cannot be dismissed without choosing, so an edit is never lost silently.
 */
export function ConflictDialog({
  open,
  changes,
  onReload,
  onKeepMine,
  busy = false,
}: ConflictDialogProps) {
  const { t } = useTranslation();
  const focus = useFocusReturn();
  return (
    <AlertDialog.Root open={open}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <AlertDialog.Content
          onOpenAutoFocus={focus.onOpenAutoFocus}
          onCloseAutoFocus={focus.onCloseAutoFocus}
          className="fixed inset-0 z-50 m-auto grid h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl gap-4 overflow-y-auto rounded-xl border bg-background p-6 shadow-lg"
        >
          <AlertDialog.Title className="text-lg font-semibold">
            {t('conflict.title')}
          </AlertDialog.Title>
          <AlertDialog.Description className="text-sm text-muted-foreground">
            {t('conflict.description')}
          </AlertDialog.Description>
          {changes.length > 0 ? (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <caption className="sr-only">{t('conflict.tableCaption')}</caption>
                <thead className="bg-muted/50">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {t('conflict.field')}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {t('conflict.mine')}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {t('conflict.latest')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {changes.map((change) => (
                    <tr key={change.id} className="border-t align-top">
                      <th scope="row" className="px-3 py-2 text-start font-medium">
                        {change.label}
                        {change.collides ? (
                          <span className="mt-1 block text-xs font-normal text-warning-foreground">
                            {t('conflict.collides')}
                          </span>
                        ) : null}
                      </th>
                      <td className="px-3 py-2">{change.mine}</td>
                      <td className="px-3 py-2">{change.latest ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" disabled={busy} onClick={onKeepMine}>
              {t('conflict.keepMine')}
            </Button>
            <Button loading={busy} onClick={onReload}>
              {t('conflict.reload')}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
