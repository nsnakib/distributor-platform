import {
  invalidateApiPath,
  StockCountStatus,
  useListStockCountsInfinite,
  useStartStockCount,
  type StockCount,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  DataTable,
  EmptyState,
  Field,
  FilterSelect,
  FormDialog,
  Input,
  ListToolbar,
  NativeSelect,
  notifySuccess,
  useErrorMessage,
  useListState,
  type DataTableColumn,
} from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Can } from '../../auth/permissions';
import { PageHeader } from '../../layout/page-header';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { CountStatusBadge } from './adjustment-status-badge';
import { PersonName } from './people';
import { useUserNames } from './use-user-names';
import { DateTimeText } from './product-info';
import { useStockErrorMessage } from './stock-errors';
import { useActiveWarehouses } from './warehouse-options';

const STATUSES = Object.values(StockCountStatus);

function StartCountDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const message = useStockErrorMessage();
  const warehouses = useActiveWarehouses();
  const start = useStartStockCount();
  const idempotency = useFormIdempotencyKey();
  const [chosen, setChosen] = useState('');
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const onlyWarehouse = warehouses.options.length === 1 ? warehouses.options[0]?.value : undefined;
  const warehouseId = chosen === '' ? (onlyWarehouse ?? '') : chosen;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!warehouseId) {
      setMissing(true);
      return;
    }
    setProblem(null);
    const data = { warehouseId, ...(note.trim() ? { note: note.trim() } : {}) };
    try {
      const response = await start.mutateAsync({
        data,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(data)) },
      });
      idempotency.settle();
      await invalidateApiPath(queryClient, '/api/v1/stock/counts');
      notifySuccess(t('stock.counts.started'));
      void navigate(`/stock/counts/${response.data.id}`);
    } catch (error) {
      idempotency.settle(error);
      setProblem(message(error));
    }
  };

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('stock.counts.startTitle')}
      description={t('stock.counts.startBody')}
      formId="start-count-form"
      submitLabel={t('stock.counts.start')}
      loading={start.isPending}
    >
      <form
        id="start-count-form"
        noValidate
        onSubmit={(event) => void submit(event)}
        className="grid gap-4"
      >
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
        <Field
          label={t('stock.counts.warehouse')}
          error={missing && !warehouseId ? t('validation.required') : undefined}
        >
          {(control) => (
            <NativeSelect
              {...control}
              value={warehouseId}
              onChange={(event) => setChosen(event.target.value)}
            >
              <option value="">{t('stock.choose')}</option>
              {warehouses.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label={t('stock.counts.note')} hint={t('stock.counts.noteHint')}>
          {(control) => (
            <Input
              {...control}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </Field>
      </form>
    </FormDialog>
  );
}

/** DW-ST-06: cycle counts, newest first (FE-4.03). */
export function StockCountsPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const [params, setParams] = useSearchParams();
  const state = useListState([params, setParams], { filters: ['status', 'warehouseId'] });
  const warehouses = useActiveWarehouses();
  const names = useUserNames();
  const [starting, setStarting] = useState(false);

  const status = STATUSES.find((value) => value === state.filters.status);
  const query = useListStockCountsInfinite(
    {
      limit: 25,
      ...(status ? { status } : {}),
      ...(state.filters.warehouseId ? { warehouseId: state.filters.warehouseId } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<StockCount>[] = [
    {
      id: 'countNo',
      header: t('stock.counts.countNo'),
      primary: true,
      cell: (row) => (
        <Link
          to={`/stock/counts/${row.id}`}
          dir="ltr"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {row.countNo}
        </Link>
      ),
    },
    {
      id: 'warehouse',
      header: t('stock.counts.warehouse'),
      cell: (row) => warehouses.byId.get(row.warehouseId)?.name ?? '—',
    },
    {
      id: 'status',
      header: t('stock.counts.status'),
      cell: (row) => <CountStatusBadge status={row.status} />,
    },
    {
      id: 'countedBy',
      header: t('stock.counts.countedBy'),
      hideOnCard: true,
      cell: (row) => <PersonName userId={row.countedBy} names={names} />,
    },
    {
      id: 'created',
      header: t('stock.counts.created'),
      hideOnCard: true,
      cell: (row) => <DateTimeText value={row.createdAt} />,
    },
    {
      id: 'submitted',
      header: t('stock.counts.submitted'),
      hideOnCard: true,
      cell: (row) => (row.submittedAt ? <DateTimeText value={row.submittedAt} /> : '—'),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('stock.counts.title')}
        description={t('stock.counts.description')}
        actions={
          <Can permission="stock.adjust.request">
            <Button onClick={() => setStarting(true)}>
              <ClipboardList aria-hidden="true" />
              {t('stock.counts.start')}
            </Button>
          </Can>
        }
      />
      <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
        <FilterSelect
          label={t('stock.counts.status')}
          value={status ?? ''}
          onChange={(value) => state.setFilter('status', value)}
          options={STATUSES.map((value) => ({ value, label: t(`stock.countStatus.${value}`) }))}
        />
        <FilterSelect
          label={t('stock.counts.warehouse')}
          value={state.filters.warehouseId ?? ''}
          onChange={(value) => state.setFilter('warehouseId', value)}
          options={warehouses.options}
        />
      </ListToolbar>
      <DataTable
        caption={t('stock.counts.title')}
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        getRowLabel={(row) => row.countNo}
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
        isRefreshing={query.isFetching && !query.isFetchingNextPage && !query.isPending}
        empty={
          <EmptyState
            title={state.hasFilters ? t('stock.counts.emptyFiltered') : t('stock.counts.empty')}
            description={state.hasFilters ? undefined : t('stock.counts.emptyBody')}
          />
        }
      />
      {starting ? <StartCountDialog onClose={() => setStarting(false)} /> : null}
    </>
  );
}
