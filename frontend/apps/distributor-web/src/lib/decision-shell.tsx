import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@distributor/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Dialog of a decision (approve, reject, verify, resolve): the refusal stays inside with its
 * wording; when someone decided first (`stale`) only Close is offered because the screen behind
 * has been refreshed.
 */
export function DecisionShell({
  title,
  description,
  children,
  problem,
  stale = false,
  busy,
  submitLabel,
  destructive = false,
  onSubmit,
  onClose,
}: {
  title: string;
  description: string;
  children?: ReactNode;
  problem: string | null;
  stale?: boolean;
  busy: boolean;
  submitLabel: string;
  destructive?: boolean;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {stale ? t('common.close') : t('common.cancel')}
          </Button>
          {stale ? null : (
            <Button
              variant={destructive ? 'destructive' : 'default'}
              loading={busy}
              onClick={onSubmit}
            >
              {submitLabel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
