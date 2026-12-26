import { useCallback, useState } from 'react';

/** A named filter set of the order list, kept on this device (FE-3.01). */
export interface SavedView {
  id: string;
  name: string;
  /** URL query string of the list without the leading `?`. */
  search: string;
}

const storageKey = (userKey: string) => `orders.views.v1:${userKey}`;

const isView = (value: unknown): value is SavedView =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as SavedView).id === 'string' &&
  typeof (value as SavedView).name === 'string' &&
  typeof (value as SavedView).search === 'string';

export const loadViews = (userKey: string): SavedView[] => {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(storageKey(userKey)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isView) : [];
  } catch {
    return [];
  }
};

const storeViews = (userKey: string, views: readonly SavedView[]) => {
  try {
    window.localStorage.setItem(storageKey(userKey), JSON.stringify(views));
  } catch {
    // Storage full or blocked: the views of this session still work.
  }
};

/** A view with the same name (any case) is replaced instead of duplicated. */
export const withView = (
  views: readonly SavedView[],
  name: string,
  search: string,
): SavedView[] => {
  const wanted = name.trim();
  const others = views.filter((view) => view.name.toLowerCase() !== wanted.toLowerCase());
  return [...others, { id: crypto.randomUUID(), name: wanted, search }];
};

export const withoutView = (views: readonly SavedView[], id: string): SavedView[] =>
  views.filter((view) => view.id !== id);

/** Query string of the list for storing: sorted, so equal filters compare equal. */
export const canonicalSearch = (params: URLSearchParams): string => {
  const entries = [...params.entries()].filter(([, value]) => value !== '');
  entries.sort(([a], [b]) => a.localeCompare(b));
  return new URLSearchParams(entries).toString();
};

export const useSavedViews = (userKey: string | undefined) => {
  const [views, setViews] = useState<SavedView[]>(() => (userKey ? loadViews(userKey) : []));
  const [forUser, setForUser] = useState(userKey);
  // The user is known only after /me loaded: read the stored views then.
  if (forUser !== userKey) {
    setForUser(userKey);
    setViews(userKey ? loadViews(userKey) : []);
  }
  const update = useCallback(
    (next: SavedView[]) => {
      setViews(next);
      if (userKey) storeViews(userKey, next);
    },
    [userKey],
  );
  return {
    views,
    add: (name: string, search: string) => update(withView(views, name, search)),
    remove: (id: string) => update(withoutView(views, id)),
  };
};
