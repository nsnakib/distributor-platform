import { useTranslation } from 'react-i18next';
import { Toaster as Sonner, toast } from 'sonner';

export { toast };

/**
 * Global toasts (UX component inventory: Toast): polite live region (sonner puts `aria-live` on the
 * region, so every toast is announced when it appears), 5 s; errors persist until dismissed (use
 * `notifyError`). Toasts are never the only place a critical error appears: those are inline
 * `role="alert"` messages. The region and close button names are translated.
 */
export function Toaster() {
  const { i18n, t } = useTranslation();
  return (
    <Sonner
      position="top-center"
      closeButton
      richColors
      duration={5000}
      dir={i18n.dir()}
      containerAriaLabel={t('common.messages')}
      toastOptions={{ classNames: { toast: 'font-sans' }, closeButtonAriaLabel: t('common.close') }}
    />
  );
}

export const notifyError = (message: string, description?: string): void => {
  toast.error(message, { duration: Number.POSITIVE_INFINITY, description });
};

export const notifySuccess = (message: string): void => {
  toast.success(message);
};
