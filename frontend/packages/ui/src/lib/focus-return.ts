import { useRef } from 'react';

/**
 * Radix returns focus to the dialog's own `Trigger` when it closes. Every dialog and sheet here is
 * opened by state (a plain button sets `open`), so there is no Trigger and focus would drop to
 * `<body>`: a keyboard or screen reader user loses their place (WCAG 2.4.3). This remembers the
 * element that had focus when the dialog opened and gives focus back to it on close. When that
 * element is gone the Radix default applies.
 */
export function useFocusReturn() {
  const origin = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      const active = document.activeElement;
      origin.current = active instanceof HTMLElement && active !== document.body ? active : null;
    },
    onCloseAutoFocus: (event: Event) => {
      const element = origin.current;
      origin.current = null;
      if (element?.isConnected) {
        event.preventDefault();
        element.focus();
      }
    },
  };
}
