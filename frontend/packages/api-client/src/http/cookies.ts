export const CSRF_COOKIE = '__Host-csrf';
export const CSRF_HEADER = 'X-CSRF-Token';

export const readCookie = (name: string): string | null => {
  if (typeof document === 'undefined') return null;
  for (const part of document.cookie.split(';')) {
    const [rawKey, ...rest] = part.trim().split('=');
    if (rawKey === name) return decodeURIComponent(rest.join('='));
  }
  return null;
};

/** The double-submit CSRF token (D12); the cookie is set by login/refresh and is not HttpOnly. */
export const getCsrfToken = (): string | null => readCookie(CSRF_COOKIE);
