/**
 * After a failed submit, put focus on the first field marked `aria-invalid="true"`, so a screen
 * reader reads its label and its error (`aria-describedby`) and a keyboard user starts fixing
 * it (WCAG 3.3.1, 3.3.3). Forms built on React Hook Form do this themselves; this is for the
 * hand-validated ones. Waits a frame so React has rendered the errors.
 */
export const focusFirstInvalid = (form: HTMLElement | null): void => {
  if (!form) return;
  requestAnimationFrame(() => {
    form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  });
};
