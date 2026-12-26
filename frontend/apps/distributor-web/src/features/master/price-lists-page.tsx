import {
  getPriceList,
  ifMatch,
  invalidateApiPath,
  useArchivePriceList,
  useCreatePriceList,
  useListPriceListsInfinite,
  useRestorePriceList,
  useUpdatePriceList,
  type PriceList,
  type PriceListUpdate,
} from '@distributor/api-client';
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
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
import { Plus, Upload } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { Can } from '../../auth/permissions';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, mergePatch, pageOptions } from '../../lib/pagination';
import { useVersionedForm } from '../../lib/versioned-form';
import { codeText, requiredText } from '../../lib/zod';
import { ArchiveDialog } from './archive-dialog';
import { ArchivedFilter } from './archived-filter';
import { CheckboxRow, TextField } from './form-fields';
import { ServerError } from './server-error';
import { StatusBadge } from './status-badge';

const schema = z.object({ code: codeText(), name: requiredText(), isDefault: z.boolean() });
type Values = z.infer<typeof schema>;

const toValues = (list?: PriceList): Values => ({
  code: list?.code ?? '',
  name: list?.name ?? '',
  isDefault: list?.isDefault ?? false,
});

/** Header fields of a price list: name and the default flag (the code is fixed once created). */
export function PriceListForm({
  list,
  canManage,
  onSaved,
}: {
  list?: PriceList | undefined;
  canManage: boolean;
  onSaved?: (saved: PriceList) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const create = useCreatePriceList();
  const update = useUpdatePriceList();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(list) });
  const versioned = useVersionedForm<Values, PriceList>({
    form,
    entity: list,
    toValues,
    fields: [
      { name: 'name', label: t('priceLists.name') },
      { name: 'isDefault', label: t('priceLists.isDefault') },
    ],
    create: async (values) =>
      (
        await create.mutateAsync({
          data: { code: values.code, name: values.name, isDefault: values.isDefault },
        })
      ).data,
    save: async (changed, version, entity) =>
      (
        await update.mutateAsync({
          id: entity.id,
          data: mergePatch<PriceListUpdate>({
            ...(changed.name === undefined ? {} : { name: changed.name }),
            ...(changed.isDefault === undefined ? {} : { isDefault: changed.isDefault }),
          }),
          headers: { 'If-Match': ifMatch(version) },
        })
      ).data,
    reload: async (entity) => (await getPriceList(entity.id)).data,
    onSaved: (saved) => {
      void invalidateApiPath(queryClient, '/api/v1/price-lists');
      void invalidateApiPath(queryClient, '/api/v1/tenant-settings');
      onSaved?.(saved);
    },
  });
  return (
    <>
      <form
        id="price-list-form"
        noValidate
        onSubmit={(event) => void versioned.submit(event)}
        className="grid gap-4"
      >
        <ServerError form={form} />
        <TextField
          form={form}
          name="code"
          label={t('priceLists.code')}
          dir="ltr"
          maxLength={32}
          disabled={list !== undefined || !canManage}
        />
        <TextField
          form={form}
          name="name"
          label={t('priceLists.name')}
          maxLength={200}
          disabled={!canManage}
        />
        <CheckboxRow
          form={form}
          name="isDefault"
          label={t('priceLists.isDefault')}
          hint={t('priceLists.isDefaultHint')}
          disabled={!canManage}
          className=""
        />
        {list && canManage ? (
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
    </>
  );
}

/** DW-MD-09: price lists; exactly one default per tenant (enforced by the API). */
export function PriceListsPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const state = useListState(useSearchParams(), {
    filters: ['includeArchived'],
    defaultSort: 'name',
  });
  const { allowed: canManage = false } = usePermission('pricing.manage');
  const { allowed: canImport = false } = usePermission('imports.catalogue');
  const [creating, setCreating] = useState(false);
  const [archiving, setArchiving] = useState<PriceList | null>(null);
  const archive = useArchivePriceList();
  const restore = useRestorePriceList();

  const query = useListPriceListsInfinite(
    {
      limit: 50,
      ...(state.q ? { q: state.q } : {}),
      ...(state.sort ? { sort: state.sort } : {}),
      ...(state.filters.includeArchived === 'true' ? { includeArchived: true } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<PriceList>[] = [
    {
      id: 'code',
      header: t('priceLists.code'),
      sortField: 'code',
      cell: (p) => <span dir="ltr">{p.code}</span>,
    },
    {
      id: 'name',
      header: t('priceLists.name'),
      primary: true,
      sortField: 'name',
      cell: (p) => (
        <Link
          to={`/master/price-lists/${p.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {p.name}
        </Link>
      ),
    },
    {
      id: 'default',
      header: t('priceLists.default'),
      cell: (p) =>
        p.isDefault ? <Badge variant="success">{t('priceLists.defaultBadge')}</Badge> : '—',
    },
    {
      id: 'currency',
      header: t('priceLists.currency'),
      cell: (p) => <span dir="ltr">{p.currency}</span>,
    },
    { id: 'status', header: t('master.status'), cell: (p) => <StatusBadge status={p.status} /> },
  ];
  const actions = (row: PriceList): RowAction<PriceList>[] => [
    {
      id: 'open',
      label: canManage ? t('priceLists.editPrices') : t('common.view'),
      onSelect: (p) => void navigate(`/master/price-lists/${p.id}`),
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
      onSelect: (p) => {
        void restore
          .mutateAsync({ id: p.id })
          .then(() => {
            notifySuccess(t('master.restored'));
            return invalidateApiPath(queryClient, '/api/v1/price-lists');
          })
          .catch((error: unknown) => handleProblem(error));
      },
    },
  ];

  return (
    <>
      <PageHeader
        title={t('priceLists.title')}
        description={t('priceLists.description')}
        actions={
          <>
            {canImport ? (
              <Button asChild variant="outline">
                <Link to="/master/imports?upload=PRICE_LISTS">
                  <Upload aria-hidden="true" />
                  {t('priceLists.import')}
                </Link>
              </Button>
            ) : null}
            <Can permission="pricing.manage">
              <Button onClick={() => setCreating(true)}>
                <Plus aria-hidden="true" />
                {t('priceLists.new')}
              </Button>
            </Can>
          </>
        }
      />
      <ListToolbar
        searchLabel={t('priceLists.search')}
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
        caption={t('priceLists.title')}
        columns={columns}
        rows={rows}
        getRowId={(p) => p.id}
        getRowLabel={(p) => p.name}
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
        empty={<EmptyState title={t('priceLists.empty')} description={t('priceLists.emptyBody')} />}
      />
      {creating ? (
        <FormSheet
          open
          onOpenChange={(open) => {
            if (!open) setCreating(false);
          }}
          title={t('priceLists.newTitle')}
          formId="price-list-form"
          submitLabel={t('priceLists.create')}
        >
          <PriceListForm
            canManage
            onSaved={(saved) => {
              setCreating(false);
              void navigate(`/master/price-lists/${saved.id}`);
            }}
          />
        </FormSheet>
      ) : null}
      <ArchiveDialog
        open={archiving !== null}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
        title={t('priceLists.archiveTitle', { name: archiving?.name ?? '' })}
        description={t('priceLists.archiveBody')}
        confirmLabel={t('common.archive')}
        run={() => archive.mutateAsync({ id: archiving?.id ?? '' })}
        onDone={() => {
          notifySuccess(t('master.archived'));
          void invalidateApiPath(queryClient, '/api/v1/price-lists');
        }}
      />
    </>
  );
}
