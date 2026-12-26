import {
  TripStatus,
  useListDeliveryTripsInfinite,
  type ListDeliveryTripsParams,
  type TripSummary,
} from '@distributor/api-client';
import {
  Button,
  DataTable,
  EmptyState,
  Field,
  FilterSelect,
  Input,
  ListToolbar,
  useErrorMessage,
  useListState,
  type DataTableColumn,
  type RowAction,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Can } from '../../auth/permissions';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { useRouteLookup } from '../master/lookups';
import { isIsoDate } from './trip-logic';
import { TripStatusBadge } from './trip-status-badge';
import { useActiveStaff } from './use-active-staff';

const STATUSES = Object.values(TripStatus);

/** FE-5.03: the dispatch board, trips by date with their route, driver and state. */
export function TripsPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const state = useListState([params, setParams], {
    filters: ['status', 'routeId', 'driverId', 'tripDateFrom', 'tripDateTo'],
  });
  const routes = useRouteLookup();
  const staff = useActiveStaff();

  const status = STATUSES.find((value) => value === state.filters.status);
  const from = state.filters.tripDateFrom ?? '';
  const to = state.filters.tripDateTo ?? '';
  const queryParams: ListDeliveryTripsParams = {
    limit: 25,
    ...(status ? { status } : {}),
    ...(state.filters.routeId ? { routeId: state.filters.routeId } : {}),
    ...(state.filters.driverId ? { driverId: state.filters.driverId } : {}),
    ...(isIsoDate(from) ? { tripDateFrom: from } : {}),
    ...(isIsoDate(to) ? { tripDateTo: to } : {}),
  };
  const query = useListDeliveryTripsInfinite(queryParams, { query: pageOptions });
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<TripSummary>[] = [
    {
      id: 'tripNo',
      header: t('trips.columns.tripNo'),
      primary: true,
      cell: (trip) => (
        <Link
          to={`/trips/${trip.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          <span dir="ltr">{trip.tripNo}</span>
        </Link>
      ),
    },
    {
      id: 'date',
      header: t('trips.columns.date'),
      cell: (trip) => formatters.date(trip.tripDate),
    },
    { id: 'route', header: t('trips.columns.route'), cell: (trip) => trip.routeName },
    { id: 'driver', header: t('trips.columns.driver'), cell: (trip) => trip.driverName },
    {
      id: 'status',
      header: t('trips.columns.status'),
      cell: (trip) => <TripStatusBadge status={trip.status} />,
    },
    {
      id: 'stops',
      header: t('trips.columns.stops'),
      className: 'text-end',
      cell: (trip) => formatters.number(trip.stopCount),
    },
    {
      id: 'vehicle',
      header: t('trips.columns.vehicle'),
      hideOnCard: true,
      cell: (trip) => trip.vehicleNote ?? '—',
    },
  ];
  const actions = (trip: TripSummary): RowAction<TripSummary>[] => [
    { id: 'open', label: t('trips.open'), onSelect: () => void navigate(`/trips/${trip.id}`) },
  ];

  return (
    <>
      <PageHeader
        title={t('trips.title')}
        description={t('trips.description')}
        actions={
          <Can permission="trips.manage">
            <Button asChild>
              <Link to="/trips/new">
                <Plus aria-hidden="true" />
                {t('trips.new')}
              </Link>
            </Button>
          </Can>
        }
      />
      <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
        <FilterSelect
          label={t('trips.filters.status')}
          value={status ?? ''}
          onChange={(value) => state.setFilter('status', value)}
          options={STATUSES.map((value) => ({ value, label: t(`trips.status.${value}`) }))}
        />
        <Field label={t('trips.filters.from')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              value={from}
              onChange={(event) => state.setFilter('tripDateFrom', event.target.value)}
            />
          )}
        </Field>
        <Field label={t('trips.filters.to')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              value={to}
              onChange={(event) => state.setFilter('tripDateTo', event.target.value)}
            />
          )}
        </Field>
        {routes.items.length > 0 ? (
          <FilterSelect
            label={t('trips.filters.route')}
            value={state.filters.routeId ?? ''}
            onChange={(value) => state.setFilter('routeId', value)}
            options={routes.items.map((route) => ({ value: route.id, label: route.name }))}
          />
        ) : null}
        <FilterSelect
          label={t('trips.filters.driver')}
          value={state.filters.driverId ?? ''}
          onChange={(value) => state.setFilter('driverId', value)}
          options={[{ value: 'me', label: t('trips.filters.mine') }, ...staff.options]}
        />
      </ListToolbar>
      <DataTable
        caption={t('trips.title')}
        columns={columns}
        rows={rows}
        getRowId={(trip) => trip.id}
        getRowLabel={(trip) => trip.tripNo}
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
        rowActions={actions}
        empty={
          <EmptyState
            title={state.hasFilters ? t('trips.emptyFiltered') : t('trips.empty')}
            description={state.hasFilters ? undefined : t('trips.emptyBody')}
          />
        }
      />
    </>
  );
}
