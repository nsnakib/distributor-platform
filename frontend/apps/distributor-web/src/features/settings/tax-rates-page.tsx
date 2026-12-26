import {
  getTaxRate,
  ifMatch,
  invalidateApiPath,
  useArchiveTaxRate,
  useCreateTaxRate,
  useListTaxRatesInfinite,
  useUpdateTaxRate,
  type TaxRate,
  type TaxRateUpdate,
  type TenantSettings,
} from '@distributor/api-client';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTable,
  FormSheet,
  ListToolbar,
  notifySuccess,
  useErrorMessage,
  useListState,
  type DataTableColumn,
  type RowAction,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { Can } from '../../auth/permissions';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, mergePatch, pageOptions } from '../../lib/pagination';
import { useTenantMoney } from '../../lib/tenant-money';
import { useVersionedForm } from '../../lib/versioned-form';
import { requiredText } from '../../lib/zod';
import { ArchiveDialog } from '../master/archive-dialog';
import { ArchivedFilter } from '../master/archived-filter';
import { CheckboxRow, DecimalField, TextField } from '../master/form-fields';
import { ServerError } from '../master/server-error';
import { StatusBadge } from '../master/status-badge';
import { SettingsLoader } from './settings-loader';
import { useSettingsForm } from './use-settings-form';
import { percentText } from '../../lib/zod';

const schema = z.object({
  categoryCode: z
    .string()
    .trim()
    .regex(/^[A-Z0-9_]{1,32}$/, 'validation.taxCode'),
  name: requiredText(100),
  rate: percentText(),
});
type Values = z.infer<typeof schema>;

function TaxRateSheet({ rate, onClose }: { rate?: TaxRate | undefined; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const money = useTenantMoney();
  const create = useCreateTaxRate();
  const update = useUpdateTaxRate();
  const toValues = (entity?: TaxRate): Values => ({
    categoryCode: entity?.categoryCode ?? '',
    name: entity?.name ?? '',
    rate: entity ? money.percentToText(entity.rateBps) : '',
  });
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(rate) });
  const versioned = useVersionedForm<Values, TaxRate>({
    form,
    entity: rate,
    toValues,
    fields: [
      { name: 'name', label: t('tax.name') },
      { name: 'rate', label: t('tax.rate'), format: (value) => `${String(value)}%` },
    ],
    create: async (values) =>
      (
        await create.mutateAsync({
          data: {
            categoryCode: values.categoryCode,
            name: values.name,
            rateBps: money.percentFromText(values.rate) ?? 0,
          },
        })
      ).data,
    save: async (changed, version, entity) =>
      (
        await update.mutateAsync({
          id: entity.id,
          data: mergePatch<TaxRateUpdate>({
            ...(changed.name === undefined ? {} : { name: changed.name }),
            ...(changed.rate === undefined ? {} : { rateBps: money.percentFromText(changed.rate) }),
          }),
          headers: { 'If-Match': ifMatch(version) },
        })
      ).data,
    reload: async (entity) => (await getTaxRate(entity.id)).data,
    onSaved: () => {
      void invalidateApiPath(queryClient, '/api/v1/tax-rates');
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
        title={rate ? t('tax.editTitle') : t('tax.newTitle')}
        description={t('tax.appliesLater')}
        formId="tax-rate-form"
        submitLabel={t('common.save')}
        loading={form.formState.isSubmitting}
      >
        <form
          id="tax-rate-form"
          noValidate
          onSubmit={(event) => void versioned.submit(event)}
          className="grid gap-4"
        >
          <ServerError form={form} />
          <TextField
            form={form}
            name="categoryCode"
            label={t('tax.categoryCode')}
            hint={t('tax.categoryCodeHint')}
            dir="ltr"
            maxLength={32}
            disabled={rate !== undefined}
          />
          <TextField form={form} name="name" label={t('tax.name')} maxLength={100} />
          <DecimalField form={form} name="rate" label={t('tax.rate')} suffix="%" />
        </form>
      </FormSheet>
      {versioned.conflictDialog}
    </>
  );
}

const includeSchema = z.object({ pricesIncludeTax: z.boolean() });
type IncludeValues = z.infer<typeof includeSchema>;

/** Worked example with exact integer arithmetic: 100.00 net at the first active rate. */
function TaxExample({ includeTax, rate }: { includeTax: boolean; rate: TaxRate | undefined }) {
  const { t } = useTranslation();
  const money = useTenantMoney();
  const formatters = useFormatters();
  const bps = rate?.rateBps ?? 1500;
  const net = 100 * 10 ** money.exponent;
  const tax = Math.round((net * bps) / 10_000);
  const gross = net + tax;
  const values = {
    net: money.format(net),
    tax: money.format(tax),
    gross: money.format(gross),
    rate: formatters.percentFromBps(bps),
  };
  return (
    <p className="rounded-md bg-muted px-3 py-2 text-sm" aria-live="polite">
      {includeTax ? t('tax.exampleIncluded', values) : t('tax.exampleExcluded', values)}
    </p>
  );
}

function PricesIncludeTaxForm({
  settings,
  rate,
}: {
  settings: TenantSettings;
  rate: TaxRate | undefined;
}) {
  const { t } = useTranslation();
  const { form, versioned, canManage } = useSettingsForm<IncludeValues>({
    settings,
    schema: includeSchema,
    toValues: (s) => ({ pricesIncludeTax: s?.pricesIncludeTax ?? true }),
    fields: [{ name: 'pricesIncludeTax', label: t('tax.pricesIncludeTax') }],
    toPatch: (changed) => ({ pricesIncludeTax: changed.pricesIncludeTax }),
  });
  const includeTax = form.watch('pricesIncludeTax');
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>{t('tax.pricingTitle')}</CardTitle>
        <CardDescription>{t('tax.pricingBody')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={(event) => void versioned.submit(event)} className="grid gap-4">
          <ServerError form={form} />
          <CheckboxRow
            form={form}
            name="pricesIncludeTax"
            label={t('tax.pricesIncludeTax')}
            hint={t('tax.pricesIncludeTaxHint')}
            disabled={!canManage}
          />
          <TaxExample includeTax={includeTax} rate={rate} />
          {canManage ? (
            <Button
              type="submit"
              className="justify-self-start"
              loading={form.formState.isSubmitting}
            >
              {t('common.save')}
            </Button>
          ) : null}
        </form>
        {versioned.conflictDialog}
      </CardContent>
    </Card>
  );
}

/** DW-SET-08: tax categories and rates, with the prices-include-tax switch. */
export function TaxRatesPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const state = useListState(useSearchParams(), {
    filters: ['includeArchived'],
    defaultSort: 'categoryCode',
  });
  const { allowed: canManage = false } = usePermission('settings.manage');
  const [sheet, setSheet] = useState<{ rate?: TaxRate } | null>(null);
  const [archiving, setArchiving] = useState<TaxRate | null>(null);
  const archive = useArchiveTaxRate();

  const query = useListTaxRatesInfinite(
    {
      limit: 50,
      ...(state.q ? { q: state.q } : {}),
      ...(state.sort ? { sort: state.sort } : {}),
      ...(state.filters.includeArchived === 'true' ? { includeArchived: true } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);
  const firstActive = rows.find((row) => row.status === 'ACTIVE');

  const columns: DataTableColumn<TaxRate>[] = [
    {
      id: 'categoryCode',
      header: t('tax.categoryCode'),
      primary: true,
      sortField: 'categoryCode',
      cell: (r) => (
        <span dir="ltr" className="font-medium">
          {r.categoryCode}
        </span>
      ),
    },
    { id: 'name', header: t('tax.name'), sortField: 'name', cell: (r) => r.name },
    { id: 'rate', header: t('tax.rate'), cell: (r) => formatters.percentFromBps(r.rateBps) },
    { id: 'validFrom', header: t('tax.validFrom'), cell: (r) => formatters.date(r.validFrom) },
    { id: 'status', header: t('master.status'), cell: (r) => <StatusBadge status={r.status} /> },
  ];
  const actions = (row: TaxRate): RowAction<TaxRate>[] => [
    {
      id: 'edit',
      label: t('common.edit'),
      hidden: !canManage || row.status === 'ARCHIVED',
      onSelect: (r) => setSheet({ rate: r }),
    },
    {
      id: 'archive',
      label: t('common.archive'),
      destructive: true,
      hidden: !canManage || row.status === 'ARCHIVED',
      onSelect: setArchiving,
    },
  ];

  return (
    <>
      <PageHeader
        title={t('tax.title')}
        description={t('tax.description')}
        actions={
          <Can permission="settings.manage">
            <Button onClick={() => setSheet({})}>
              <Plus aria-hidden="true" />
              {t('tax.new')}
            </Button>
          </Can>
        }
      />
      <SettingsLoader>
        {(settings) => <PricesIncludeTaxForm settings={settings} rate={firstActive} />}
      </SettingsLoader>
      <ListToolbar
        searchLabel={t('tax.search')}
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
        caption={t('tax.title')}
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        getRowLabel={(r) => r.name}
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
        <TaxRateSheet
          key={sheet.rate?.id ?? 'new'}
          rate={sheet.rate}
          onClose={() => setSheet(null)}
        />
      ) : null}
      <ArchiveDialog
        open={archiving !== null}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
        title={t('tax.archiveTitle', { name: archiving?.name ?? '' })}
        description={t('tax.archiveBody')}
        confirmLabel={t('common.archive')}
        run={() => archive.mutateAsync({ id: archiving?.id ?? '' })}
        onDone={() => {
          notifySuccess(t('master.archived'));
          void invalidateApiPath(queryClient, '/api/v1/tax-rates');
        }}
      />
    </>
  );
}
