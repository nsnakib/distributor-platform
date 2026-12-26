import { X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/cn';
import { useFocusReturn } from '../lib/focus-return';
import { Button } from './button';

export interface SideSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Buttons pinned to the bottom of the sheet. */
  footer?: ReactNode;
  className?: string;
}

/**
 * Quick view or edit without leaving the list (UX component inventory: SideSheet). Opens at the
 * inline end (mirrors in RTL) and covers the full screen on phones. Focus is trapped and Escape
 * closes it.
 */
export function SideSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  className,
}: SideSheetProps) {
  const { t } = useTranslation();
  const focus = useFocusReturn();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <DialogPrimitive.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          onOpenAutoFocus={focus.onOpenAutoFocus}
          onCloseAutoFocus={focus.onCloseAutoFocus}
          className={cn(
            'fixed inset-y-0 end-0 z-50 flex w-full flex-col gap-4 border-s bg-background shadow-lg sm:max-w-md',
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b p-4">
            <div className="grid gap-1">
              <DialogPrimitive.Title className="text-lg font-semibold">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="text-sm text-muted-foreground">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            <DialogPrimitive.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t('common.close')}>
                <X aria-hidden="true" />
              </Button>
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4">{children}</div>
          {footer ? (
            <div className="flex flex-col-reverse gap-2 border-t p-4 sm:flex-row sm:justify-end">
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export interface FormPanelProps extends Omit<SideSheetProps, 'footer' | 'children'> {
  /** `id` of the `<form>` rendered in `children`; the submit button below targets it. */
  formId: string;
  submitLabel: ReactNode;
  loading?: boolean;
  submitDisabled?: boolean;
  children: ReactNode;
}

/** Side sheet whose footer holds Cancel and a submit button wired to the form inside. */
export function FormSheet({
  formId,
  submitLabel,
  loading = false,
  submitDisabled = false,
  onOpenChange,
  children,
  ...sheet
}: FormPanelProps) {
  const { t } = useTranslation();
  return (
    <SideSheet
      {...sheet}
      onOpenChange={onOpenChange}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={loading} disabled={submitDisabled}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <div className="pb-4">{children}</div>
    </SideSheet>
  );
}
