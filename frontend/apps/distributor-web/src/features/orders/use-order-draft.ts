import { useCallback, useEffect, useRef, useState } from 'react';
import { getDraftStore } from './draft-store';
import { isBlankDraft, newDraft, type OrderDraft } from './order-draft';

export type SaveState = 'saved' | 'saving' | 'failed';

export const AUTOSAVE_DELAY_MS = 400;

interface Loaded {
  key: string;
  draft: OrderDraft;
  /** True when the draft came from the device, not from a fresh start. */
  restored: boolean;
}

/**
 * FE-3.02: the order draft of this user on this device. It is loaded from the draft store, every
 * change is written back after a short pause (and on leaving the screen), and an empty draft is
 * not kept. `update` always works on the latest state, `replace` swaps the whole draft.
 */
export const useOrderDraft = (key: string | undefined) => {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const latest = useRef<Loaded | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const persist = useCallback(async () => {
    const current = latest.current;
    if (!current || !dirty.current) return;
    dirty.current = false;
    const store = getDraftStore();
    try {
      setSaveState('saving');
      if (isBlankDraft(current.draft)) await store.remove(current.key);
      else await store.save(current.key, current.draft);
      setSaveState('saved');
    } catch {
      setSaveState('failed');
    }
  }, []);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void getDraftStore()
      .load(key)
      .catch(() => undefined)
      .then((stored) => {
        if (cancelled) return;
        const draft = stored ?? newDraft();
        const next = { key, draft, restored: stored !== undefined && !isBlankDraft(stored) };
        latest.current = next;
        dirty.current = false;
        setLoaded(next);
      });
    return () => {
      cancelled = true;
      clearTimeout(timer.current);
      void persist();
    };
  }, [key, persist]);

  const schedule = useCallback(() => {
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(), AUTOSAVE_DELAY_MS);
  }, [persist]);

  const replace = useCallback(
    (next: OrderDraft) => {
      const current = latest.current;
      if (!current) return;
      const updated = { ...current, draft: { ...next, updatedAt: Date.now() } };
      latest.current = updated;
      setLoaded(updated);
      schedule();
    },
    [schedule],
  );

  const update = useCallback(
    (change: (draft: OrderDraft) => OrderDraft) => {
      const current = latest.current;
      if (current) replace(change(current.draft));
    },
    [replace],
  );

  /** Save right now (before a request, so a reload mid-flight keeps the Idempotency-Key). */
  const flush = useCallback(
    (next?: OrderDraft) => {
      if (next) replace(next);
      clearTimeout(timer.current);
      dirty.current = true;
      return persist();
    },
    [replace, persist],
  );

  /** Throw the draft away (order created, or "Start over") and begin a new one. */
  const discard = useCallback(async () => {
    const current = latest.current;
    if (!current) return;
    clearTimeout(timer.current);
    dirty.current = false;
    const fresh: Loaded = { key: current.key, draft: newDraft(), restored: false };
    latest.current = fresh;
    setLoaded(fresh);
    try {
      await getDraftStore().remove(current.key);
      setSaveState('saved');
    } catch {
      setSaveState('failed');
    }
  }, []);

  return {
    draft: loaded?.draft ?? null,
    restored: loaded?.restored ?? false,
    saveState,
    update,
    replace,
    flush,
    discard,
  };
};
