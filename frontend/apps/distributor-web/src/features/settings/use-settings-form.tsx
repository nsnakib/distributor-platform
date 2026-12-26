import {
  getTenantSettings,
  ifMatch,
  invalidateApiPath,
  useUpdateTenantSettings,
  type TenantSettings,
  type TenantSettingsUpdate,
} from '@distributor/api-client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useForm, type FieldValues, type Resolver } from 'react-hook-form';
import type { ZodType } from 'zod';
import { usePermission } from '../../auth/use-permission';
import { mergePatch } from '../../lib/pagination';
import { useVersionedForm, type VersionedField } from '../../lib/versioned-form';

/**
 * A form over a slice of the tenant settings. Saves a JSON Merge Patch with `If-Match`, shows the
 * conflict prompt on 412 (FE-2.04) and is read-only without `settings.manage`.
 */
export const useSettingsForm = <V extends FieldValues>({
  settings,
  schema,
  toValues,
  fields,
  toPatch,
}: {
  settings: TenantSettings;
  schema: ZodType<V>;
  toValues: (settings: TenantSettings | undefined) => V;
  fields: readonly VersionedField<V>[];
  /** Changed form values → API patch (text → numbers, empty → null). */
  toPatch: (changed: Partial<V>) => Record<string, unknown>;
}) => {
  const queryClient = useQueryClient();
  const update = useUpdateTenantSettings();
  const { allowed: canManage = false } = usePermission('settings.manage');
  const form = useForm<V>({
    resolver: zodResolver(schema as never) as unknown as Resolver<V>,
    defaultValues: toValues(settings) as never,
  });
  const versioned = useVersionedForm<V, TenantSettings>({
    form,
    entity: settings,
    toValues,
    fields,
    save: async (changed, version) =>
      (
        await update.mutateAsync({
          data: mergePatch<TenantSettingsUpdate>(toPatch(changed)),
          headers: { 'If-Match': ifMatch(version) },
        })
      ).data,
    reload: async () => (await getTenantSettings()).data,
    onSaved: () => void invalidateApiPath(queryClient, '/api/v1/tenant-settings'),
  });
  return { form, versioned, canManage };
};
