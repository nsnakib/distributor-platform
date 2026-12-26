import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useErrorMessage,
} from '@distributor/ui';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useProblemHandler } from '@distributor/ui';
import { isApiError } from '@distributor/api-client';

export interface ArchiveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** States the consequence ("It disappears from lists and can't be ordered"). */
  description: ReactNode;
  confirmLabel: string;
  /** Runs the action; throw the API error to show why it was refused. */
  run: () => Promise<unknown>;
  onDone?: () => void;
  destructive?: boolean;
}

/**
 * Confirm an archive / block action. When the API refuses it for a business reason (409/422, e.g.
 * `CATEGORY_IN_USE`, `WAREHOUSE_HAS_STOCK`) the dialog turns into a blocking message that names
 * the reason (UX 8.5); other errors go to a toast.
 */
export function ArchiveDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  run,
  onDone,
  destructive = true,
}: ArchiveDialogProps) {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const handleProblem = useProblemHandler();
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);

  const close = (next: boolean) => {
    if (!next) setBlocked(null);
    onOpenChange(next);
  };

  const confirm = async () => {
    setBusy(true);
    try {
      await run();
      close(false);
      onDone?.();
    } catch (error) {
      if (isApiError(error) && (error.status === 409 || error.status === 422)) {
        setBlocked(describe(error));
      } else {
        close(false);
        handleProblem(error);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{blocked ? t('master.archive.blockedTitle') : title}</DialogTitle>
          <DialogDescription>
            {blocked ? t('master.archive.blockedBody') : description}
          </DialogDescription>
        </DialogHeader>
        {blocked ? <Alert variant="warning">{blocked}</Alert> : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)}>
            {blocked ? t('common.close') : t('common.cancel')}
          </Button>
          {blocked ? null : (
            <Button
              variant={destructive ? 'destructive' : 'default'}
              loading={busy}
              onClick={() => void confirm()}
            >
              {confirmLabel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
