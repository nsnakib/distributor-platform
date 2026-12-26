/** Only same-app relative paths are accepted as `?next=` targets (no open redirects). */
export const safeNextPath = (value: string | null | undefined, fallback = '/'): string => {
  if (!value?.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return fallback;
  }
  return value;
};

export const loginPathFor = (location: { pathname: string; search: string; hash?: string }) => {
  const next = `${location.pathname}${location.search}`;
  return next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
};
