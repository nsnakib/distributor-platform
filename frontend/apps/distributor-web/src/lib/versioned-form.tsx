import { isApiError } from '@distributor/api-client';
import {
  ConflictDialog,
  notifySuccess,
  toast,
  useProblemHandler,
  type ConflictChange,
} from '@distributor/ui';
import { useEffect, useState, type ReactNode } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

/** One field of a form that takes part in conflict handling. */
export interface VersionedField<V extends FieldValues> {
  name: keyof V & string;
  /** Translated label shown in the conflict prompt. */
  label: string;
  /** Value as text for the conflict prompt (default: the value as a string; empty shows "—"). */
  format?: (value: unknown) => string;
}

export interface VersionedFormOptions<V extends FieldValues, E extends { version: number }> {
  form: UseFormReturn<V>;
  /** The record being edited; `undefined` for a create form. */
  entity: E | undefined;
  toValues: (entity: E | undefined) => V;
  fields: readonly VersionedField<V>[];
  /** Create form: send all values. Resolve with the created entity. */
  create?: (values: V) => Promise<E>;
  /**
   * Edit form: save the changed fields (only those; JSON Merge Patch) against `version` (sent as
   * `If-Match`). Resolve with the saved entity.
   */
  save?: (changed: Partial<V>, version: number, entity: E) => Promise<E>;
  /** Fetch the latest saved entity (after a 412). */
  reload?: (entity: E) => Promise<E | undefined>;
  onSaved?: (saved: E) => void;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const asText = (value: unknown): string => {
  if (value === undefined || value === null || value === '') return '—';
  if (Array.isArray(value)) return value.length === 0 ? '—' : value.join(', ');
  if (typeof value === 'boolean') return value ? '✓' : '✗';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return JSON.stringify(value);
};

interface Conflict<V extends FieldValues, E> {
  mine: V;
  latest: E | undefined;
}

/**
 * FE-2.04: the edit-form flow shared by every screen.
 *
 * Saving sends only the changed fields with the `If-Match` of the version the form is based on.
 * On `412 VERSION_CONFLICT` the latest record is loaded and the conflict prompt lists the user's
 * changed fields next to the saved values: "Reload latest" discards the edits, "Keep my edits"
 * keeps them in the form on top of the latest version, to review and save again. Field errors
 * from the server are mapped to the form (`useProblemHandler`).
 */
export const useVersionedForm = <V extends FieldValues, E extends { version: number }>({
  form,
  entity,
  toValues,
  fields,
  create,
  save,
  reload,
  onSaved,
}: VersionedFormOptions<V, E>) => {
  const { t } = useTranslation();
  const handleProblem = useProblemHandler();
  const [base, setBase] = useState(() => ({
    values: toValues(entity),
    version: entity?.version ?? 0,
  }));
  const [conflict, setConflict] = useState<Conflict<V, E> | null>(null);
  const [busy, setBusy] = useState(false);

  const changedFields = (values: V, against: V) =>
    fields.filter((field) => !same(values[field.name], against[field.name]));

  // Another part of the screen saved the record (credit section, status change) and the screen
  // refetched it: follow the new version when the user has typed nothing here. If they have, keep
  // their edits; saving then ends in the conflict prompt, which handles it explicitly.
  const entityVersion = entity?.version;
  useEffect(() => {
    if (!entity || entity.version === base.version) return;
    if (changedFields(form.getValues(), base.values).length > 0) return;
    const next = toValues(entity);
    // Syncs the form store (an external system) with the refetched record.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBase({ values: next, version: entity.version });
    form.reset(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the record's version changes
  }, [entityVersion]);

  const submit = form.handleSubmit(async (values) => {
    if (!entity) {
      try {
        const created = await create?.(values);
        notifySuccess(t('form.saved'));
        if (created) onSaved?.(created);
      } catch (error) {
        handleProblem(error, {
          setError: form.setError,
          fields: fields.map((field) => field.name as Path<V>),
        });
      }
      return;
    }
    const changed = changedFields(values, base.values);
    if (changed.length === 0) {
      toast.info(t('form.noChanges'));
      return;
    }
    const patch: Partial<V> = {};
    for (const field of changed) patch[field.name] = values[field.name];
    try {
      const saved = await save?.(patch, base.version, entity);
      if (!saved) return;
      const next = toValues(saved);
      setBase({ values: next, version: saved.version });
      form.reset(next);
      notifySuccess(t('form.saved'));
      onSaved?.(saved);
    } catch (error) {
      if (isApiError(error) && error.status === 412) {
        let latest: E | undefined;
        try {
          latest = await reload?.(entity);
        } catch {
          latest = undefined;
        }
        setConflict({ mine: values, latest });
        return;
      }
      handleProblem(error, {
        setError: form.setError,
        fields: fields.map((field) => field.name as Path<V>),
      });
    }
  });

  const reloadLatest = async () => {
    setBusy(true);
    try {
      const latest = conflict?.latest ?? (entity ? await reload?.(entity) : undefined);
      if (!latest) return;
      const next = toValues(latest);
      setBase({ values: next, version: latest.version });
      form.reset(next);
      setConflict(null);
    } catch (error) {
      handleProblem(error);
    } finally {
      setBusy(false);
    }
  };

  const keepMine = async () => {
    setBusy(true);
    try {
      const latest = conflict?.latest ?? (entity ? await reload?.(entity) : undefined);
      if (!latest) return;
      // Rebase onto the latest version. Fields the user changed keep their values; every other
      // field takes the saved value, so the next save cannot overwrite the other person's work.
      const latestValues = toValues(latest);
      const merged: V = { ...latestValues };
      for (const field of changedFields(form.getValues(), base.values)) {
        merged[field.name] = form.getValues()[field.name];
      }
      setBase({ values: latestValues, version: latest.version });
      form.reset(merged);
      setConflict(null);
      toast.info(t('form.keptMine'));
    } catch (error) {
      handleProblem(error);
    } finally {
      setBusy(false);
    }
  };

  const latestValues = conflict?.latest ? toValues(conflict.latest) : undefined;
  const changes: ConflictChange[] = conflict
    ? changedFields(conflict.mine, base.values).map((field) => {
        const format = field.format ?? asText;
        const latestValue = latestValues?.[field.name];
        return {
          id: field.name,
          label: field.label,
          mine: format(conflict.mine[field.name]),
          ...(latestValues ? { latest: format(latestValue) } : {}),
          collides: latestValues ? !same(latestValue, base.values[field.name]) : false,
        };
      })
    : [];

  const conflictDialog: ReactNode = (
    <ConflictDialog
      open={conflict !== null}
      changes={changes}
      busy={busy}
      onReload={() => void reloadLatest()}
      onKeepMine={() => void keepMine()}
    />
  );

  return { submit, conflictDialog, isConflict: conflict !== null, version: base.version };
};
