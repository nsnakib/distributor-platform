/** Read a parameter from the URL fragment, e.g. `#token=...` (API design 3.8). */
export const readFragmentParam = (name: string): string | null => {
  const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
  return new URLSearchParams(hash).get(name);
};

/** Remove the fragment so a single-use token is not kept in history or shared by accident. */
export const clearFragment = (): void => {
  if (!window.location.hash) return;
  window.history.replaceState(
    window.history.state,
    '',
    `${window.location.pathname}${window.location.search}`,
  );
};
