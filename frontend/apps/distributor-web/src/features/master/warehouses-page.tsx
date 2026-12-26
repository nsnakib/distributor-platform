import {
  getWarehouse,
  ifMatch,
  invalidateApiPath,
  useArchiveWarehouse,
  useCreateWarehouse,
  useGetTenantSettings,
  useListWarehousesInfinite,
  useRestoreWarehouse,
  useUpdateWarehouse,
  type Warehouse,
  type WarehouseUpdate,
} from '@distributor/api-client';
import {
  Button,
  DataTable,
  FormSection,
  FormSheet,
  ListToolbar,
  notifySuccess,
  useErrorMessage,
  useListState,
  useProblemHandler,
  type DataTableColumn,
  type RowAction,
} from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { Can } from '../../auth/permissions';
import { useMe } from '../../auth/use-me';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, mergePatch, pageOptions } from '../../lib/pagination';
import { useVersionedForm } from '../../lib/versioned-form';
import { codeText, requiredText } from '../../lib/zod';
import { ArchiveDialog } from './archive-dialog';
import { ArchivedFilter } from './archived-filter';
import { TextField } from './form-fields';
import { ServerError } from './server-error';
import { StatusBadge } from './status-badge';

const TIME_ZONES =
  typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];

const schema = z.object({
  code: codeText(),
  name: requiredText(),
  addressLine1: z.string().trim().max(200),
  addressLine2: z.string().trim().max(200),
  city: z.string().trim().max(100),
  regionName: z.string().trim().max(100),
  postalCode: z.string().trim().max(20),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'validation.country'),
  timeZone: z
    .string()
    .trim()
    .min(1, 'validation.required')
    .refine(
      (value) => TIME_ZONES.length === 0 || TIME_ZONES.includes(value),
      'validation.timeZone',
    ),
});
type Values = z.infer<typeof schema>;

const ADDRESS_FIELDS = [
  'addressLine1',
  'addressLine2',
  'city',
  'regionName',
  'postalCode',
] as const;

const toValues = (
  warehouse: Warehouse | undefined,
  defaults: Pick<Values, 'countryCode' | 'timeZone'>,
): Values => ({
  code: warehouse?.code ?? '',
  name: warehouse?.name ?? '',
  addressLine1: warehouse?.addressLine1 ?? '',
  addressLine2: warehouse?.addressLine2 ?? '',
  city: warehouse?.city ?? '',
  regionName: warehouse?.regionName ?? '',
  postalCode: warehouse?.postalCode ?? '',
  countryCode: warehouse?.countryCode ?? defaults.countryCode,
  timeZone: warehouse?.timeZone ?? defaults.timeZone,
});

function WarehouseSheet({
  warehouse,
  onClose,
}: {
  warehouse?: Warehouse | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const me = useMe();
  const { allowed: canReadSettings } = usePermission('settings.read');
  // The tenant country is not in `GET /me`; settings.read users get it prefilled.
  const settings = useGetTenantSettings({
    query: { enabled: canReadSettings === true, select: (r) => r.data },
  });
  const create = useCreateWarehouse();
  const update = useUpdateWarehouse();
  const defaults = {
    countryCode: settings.data?.countryCode ?? '',
    timeZone: me.data?.tenant.timeZone ?? '',
  };
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: toValues(warehouse, defaults),
  });
  // The country arrives with the settings request; fill it in unless the user typed one already.
  const loadedCountry = settings.data?.countryCode;
  useEffect(() => {
    if (!warehouse && loadedCountry && !form.getValues('countryCode')) {
      form.setValue('countryCode', loadedCountry);
    }
  }, [warehouse, loadedCountry, form]);
  const versioned = useVersionedForm<Values, Warehouse>({
    form,
    entity: warehouse,
    toValues: (entity) => toValues(entity, defaults),
    fields: [
      { name: 'code', label: t('warehouses.code') },
      { name: 'name', label: t('warehouses.name') },
      { name: 'addressLine1', label: t('warehouses.addressLine1') },
      { name: 'addressLine2', label: t('warehouses.addressLine2') },
      { name: 'city', label: t('warehouses.city') },
      { name: 'regionName', label: t('warehouses.regionName') },
      { name: 'postalCode', label: t('warehouses.postalCode') },
      { name: 'countryCode', label: t('warehouses.countryCode') },
      { name: 'timeZone', label: t('warehouses.timeZone') },
    ],
    create: async (values) =>
      (
        await create.mutateAsync({
          data: {
            code: values.code,
            name: values.name,
            countryCode: values.countryCode,
            timeZone: values.timeZone,
            ...Object.fromEntries(
              ADDRESS_FIELDS.filter((f) => values[f]).map((f) => [f, values[f]]),
            ),
          },
        })
      ).data,
    save: async (changed, version, entity) =>
      (
        await update.mutateAsync({
          id: entity.id,
          data: mergePatch<WarehouseUpdate>(
            Object.fromEntries(
              Object.entries(changed).map(([key, value]) => [
                key,
                // Clearing an optional address field sends null (JSON Merge Patch).
                (ADDRESS_FIELDS as readonly string[]).includes(key) && value === '' ? null : value,
              ]),
            ),
          ),
          headers: { 'If-Match': ifMatch(version) },
        })
      ).data,
    reload: async (entity) => (await getWarehouse(entity.id)).data,
    onSaved: () => {
      void invalidateApiPath(queryClient, '/api/v1/warehouses');
      onClose();
    },
  });
  return (
    <>
      <FormSheet
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={warehouse ? t('warehouses.editTitle') : t('warehouses.newTitle')}
        formId="warehouse-form"
        submitLabel={t('common.save')}
        loading={form.formState.isSubmitting}
      >
        <form
          id="warehouse-form"
          noValidate
          onSubmit={(event) => void versioned.submit(event)}
          className="grid gap-6"
        >
          <ServerError form={form} />
          <FormSection title={t('warehouses.basics')}>
            <TextField
              form={form}
              name="code"
              label={t('warehouses.code')}
              dir="ltr"
              maxLength={32}
            />
            <TextField form={form} name="name" label={t('warehouses.name')} maxLength={200} />
          </FormSection>
          <FormSection title={t('warehouses.address')}>
            <TextField
              form={form}
              name="addressLine1"
              label={t('warehouses.addressLine1')}
              maxLength={200}
              className="md:col-span-2"
            />
            <TextField
              form={form}
              name="addressLine2"
              label={t('warehouses.addressLine2')}
              maxLength={200}
              className="md:col-span-2"
            />
            <TextField form={form} name="city" label={t('warehouses.city')} maxLength={100} />
            <TextField
              form={form}
              name="regionName"
              label={t('warehouses.regionName')}
              maxLength={100}
            />
            <TextField
              form={form}
              name="postalCode"
              label={t('warehouses.postalCode')}
              maxLength={20}
              dir="ltr"
            />
            <TextField
              form={form}
              name="countryCode"
              label={t('warehouses.countryCode')}
              hint={t('warehouses.countryHint')}
              maxLength={2}
              dir="ltr"
            />
            <TextField
              form={form}
              name="timeZone"
              label={t('warehouses.timeZone')}
              list="warehouse-time-zones"
              dir="ltr"
              className="md:col-span-2"
            />
            <datalist id="warehouse-time-zones">
              {TIME_ZONES.map((zone) => (
                <option key={zone} value={zone} />
              ))}
            </datalist>
          </FormSection>
        </form>
      </FormSheet>
      {versioned.conflictDialog}
    </>
  );
}

/** DW-MD-01: warehouses; archive is refused while stock is on hand. */
export function WarehousesPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const state = useListState(useSearchParams(), {
    filters: ['includeArchived'],
    defaultSort: 'code',
  });
  const { allowed: canManage = false } = usePermission('warehouses.manage');
  const [sheet, setSheet] = useState<{ warehouse?: Warehouse } | null>(null);
  const [archiving, setArchiving] = useState<Warehouse | null>(null);
  const archive = useArchiveWarehouse();
  const restore = useRestoreWarehouse();

  const query = useListWarehousesInfinite(
    {
      limit: 50,
      ...(state.q ? { q: state.q } : {}),
      ...(state.sort ? { sort: state.sort } : {}),
      ...(state.filters.includeArchived === 'true' ? { includeArchived: true } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<Warehouse>[] = [
    {
      id: 'code',
      header: t('warehouses.code'),
      sortField: 'code',
      cell: (w) => <span dir="ltr">{w.code}</span>,
    },
    {
      id: 'name',
      header: t('warehouses.name'),
      primary: true,
      sortField: 'name',
      cell: (w) => <span className="font-medium">{w.name}</span>,
    },
    { id: 'city', header: t('warehouses.city'), cell: (w) => w.city ?? '—' },
    {
      id: 'country',
      header: t('warehouses.countryCode'),
      cell: (w) => <span dir="ltr">{w.countryCode}</span>,
    },
    { id: 'status', header: t('master.status'), cell: (w) => <StatusBadge status={w.status} /> },
  ];
  const actions = (row: Warehouse): RowAction<Warehouse>[] => [
    {
      id: 'edit',
      label: t('common.edit'),
      hidden: !canManage || row.status === 'ARCHIVED',
      onSelect: (w) => setSheet({ warehouse: w }),
    },
    {
      id: 'archive',
      label: t('common.archive'),
      destructive: true,
      hidden: !canManage || row.status === 'ARCHIVED',
      onSelect: setArchiving,
    },
    {
      id: 'restore',
      label: t('common.restore'),
      hidden: !canManage || row.status !== 'ARCHIVED',
      onSelect: (w) => {
        void restore
          .mutateAsync({ id: w.id })
          .then(() => {
            notifySuccess(t('master.restored'));
            return invalidateApiPath(queryClient, '/api/v1/warehouses');
          })
          .catch((error: unknown) => handleProblem(error));
      },
    },
  ];

  return (
    <>
      <PageHeader
        title={t('warehouses.title')}
        description={t('warehouses.description')}
        actions={
          <Can permission="warehouses.manage">
            <Button onClick={() => setSheet({})}>
              <Plus aria-hidden="true" />
              {t('warehouses.new')}
            </Button>
          </Can>
        }
      />
      <ListToolbar
        searchLabel={t('warehouses.search')}
        q={state.q}
        onSearch={state.setSearch}
        hasFilters={state.hasFilters}
        onClear={state.clear}
      >
        <ArchivedFilter
          value={state.filters.includeArchived ?? ''}
          onChange={(value) => state.setFilter('includeArchived', value)}
        />
      </ListToolbar>
      <DataTable
        caption={t('warehouses.title')}
        columns={columns}
        rows={rows}
        getRowId={(w) => w.id}
        getRowLabel={(w) => w.name}
        sort={state.sort}
        onSortChange={state.setSort}
        isLoading={query.isPending}
        error={
          query.isError
            ? { message: describe(query.error), requestId: query.error.requestId }
            : undefined
        }
        onRetry={() => void query.refetch()}
        hasNextPage={query.hasNextPage}
        isFetchingNextPage={query.isFetchingNextPage}
        onLoadMore={() => void query.fetchNextPage()}
        rowActions={actions}
      />
      {sheet ? (
        <WarehouseSheet
          key={sheet.warehouse?.id ?? 'new'}
          warehouse={sheet.warehouse}
          onClose={() => setSheet(null)}
        />
      ) : null}
      <ArchiveDialog
        open={archiving !== null}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
        title={t('warehouses.archiveTitle', { name: archiving?.name ?? '' })}
        description={t('warehouses.archiveBody')}
        confirmLabel={t('common.archive')}
        run={() => archive.mutateAsync({ id: archiving?.id ?? '' })}
        onDone={() => {
          notifySuccess(t('master.archived'));
          void invalidateApiPath(queryClient, '/api/v1/warehouses');
        }}
      />
    </>
  );
}
