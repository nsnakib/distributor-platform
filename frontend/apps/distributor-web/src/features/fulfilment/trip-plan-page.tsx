import {
  invalidateApiPath,
  useCreateDeliveryTrip,
  type OrderSummary,
  type TripCreate,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Field,
  Input,
  NativeSelect,
  notifySuccess,
  useErrorMessage,
} from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { PageHeader } from '../../layout/page-header';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { useRouteLookup } from '../master/lookups';
import { orderIdsOf, tripOrderCode, type TripOrderCode } from './fulfilment-errors';
import { PackedOrderList, PackedOrdersUnavailable } from './packed-orders';
import { pickableOf, usePackedOrders } from './use-packed-orders';
import { TripOrderProblem } from './trip-order-problem';
import { isIsoDate, todayIso, withoutOrders } from './trip-logic';
import { useActiveStaff } from './use-active-staff';

interface Errors {
  routeId?: string;
  driverId?: string;
  tripDate?: string;
  orders?: string;
}

/**
 * FE-5.03: plan a trip. Route, driver, date and vehicle note, then the PACKED orders of that route.
 * One Idempotency-Key belongs to this form: a retry after a network failure carries the same key,
 * so the trip can never be created twice.
 */
export function TripPlanPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const routes = useRouteLookup();
  const staff = useActiveStaff();
  const create = useCreateDeliveryTrip();
  const idempotency = useFormIdempotencyKey();

  const [routeId, setRouteId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [tripDate, setTripDate] = useState(todayIso);
  const [vehicleNote, setVehicleNote] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [orderProblem, setOrderProblem] = useState<{
    code: TripOrderCode;
    orderIds: string[];
  } | null>(null);

  const packed = usePackedOrders(routeId);
  const pickable = useMemo(() => packed.items.map(pickableOf), [packed.items]);
  const labels = useMemo(
    () => new Map(packed.items.map((order: OrderSummary) => [order.id, order.orderNo ?? order.id])),
    [packed.items],
  );
  const activeRoutes = routes.items.filter((route) => route.status === 'ACTIVE');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const next: Errors = {};
    if (routeId === '') next.routeId = t('validation.required');
    if (driverId === '') next.driverId = t('validation.required');
    if (!isIsoDate(tripDate)) next.tripDate = t('validation.required');
    if (selected.size === 0) next.orders = t('trips.plan.needOrders');
    setErrors(next);
    setProblem(null);
    setOrderProblem(null);
    if (Object.keys(next).length > 0) return;

    const note = vehicleNote.trim();
    const body: TripCreate = {
      routeId,
      driverId,
      tripDate,
      ...(note !== '' ? { vehicleNote: note } : {}),
      orderIds: pickable.filter((order) => selected.has(order.id)).map((order) => order.id),
    };
    try {
      const response = await create.mutateAsync({
        data: body,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(body)) },
      });
      idempotency.settle();
      await invalidateApiPath(queryClient, '/api/v1/delivery-trips');
      await invalidateApiPath(queryClient, '/api/v1/orders');
      notifySuccess(t('trips.plan.done'));
      void navigate(`/trips/${response.data.id}`);
    } catch (error) {
      idempotency.settle(error);
      const code = tripOrderCode(error);
      if (code) {
        setOrderProblem({ code, orderIds: orderIdsOf(error) });
        // The list may be stale (an order was cancelled or planned elsewhere).
        void invalidateApiPath(queryClient, '/api/v1/orders');
      } else {
        setProblem(describe(error));
      }
    }
  };

  const flagged = new Set(orderProblem?.orderIds ?? []);
  return (
    <div className="grid gap-6">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link to="/trips">
            <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
            {t('trips.back')}
          </Link>
        </Button>
      </div>
      <PageHeader title={t('trips.plan.title')} description={t('trips.plan.description')} />
      <form onSubmit={(event) => void submit(event)} noValidate className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('trips.plan.details')}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label={t('trips.fields.route')} error={errors.routeId}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={routeId}
                  onChange={(event) => {
                    setRouteId(event.target.value);
                    setSelected(new Set());
                    setOrderProblem(null);
                  }}
                >
                  <option value="">{t('trips.plan.choose')}</option>
                  {activeRoutes.map((route) => (
                    <option key={route.id} value={route.id}>
                      {route.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label={t('trips.fields.driver')} error={errors.driverId}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={driverId}
                  disabled={staff.isLoading}
                  onChange={(event) => setDriverId(event.target.value)}
                >
                  <option value="">{t('trips.plan.choose')}</option>
                  {staff.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label={t('trips.fields.date')} error={errors.tripDate}>
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  dir="ltr"
                  value={tripDate}
                  onChange={(event) => setTripDate(event.target.value)}
                />
              )}
            </Field>
            <Field label={t('trips.fields.vehicle')} hint={t('trips.fields.vehicleHint')}>
              {(control) => (
                <Input
                  {...control}
                  maxLength={200}
                  value={vehicleNote}
                  onChange={(event) => setVehicleNote(event.target.value)}
                />
              )}
            </Field>
            {staff.canRead ? null : (
              <Alert variant="warning" className="sm:col-span-2">
                {t('trips.plan.needUsers')}
              </Alert>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('trips.orders.title')}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <PackedOrdersUnavailable canRead={packed.canRead} />
            {routeId === '' ? (
              <p className="text-sm text-muted-foreground">{t('trips.plan.chooseRouteFirst')}</p>
            ) : (
              <PackedOrderList
                orders={pickable}
                selected={selected}
                flagged={flagged}
                isLoading={packed.isLoading}
                onChange={(next) => {
                  setSelected(next);
                  setErrors((current) => ({ ...current, orders: undefined }));
                }}
              />
            )}
            {errors.orders ? (
              <p className="text-sm font-medium text-destructive">{errors.orders}</p>
            ) : null}
            {orderProblem ? (
              <TripOrderProblem
                code={orderProblem.code}
                orderIds={orderProblem.orderIds}
                labels={labels}
                onRemove={() => {
                  setSelected(new Set(withoutOrders([...selected], orderProblem.orderIds)));
                  setOrderProblem(null);
                }}
              />
            ) : null}
          </CardContent>
        </Card>

        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="touch" loading={create.isPending}>
            {t('trips.plan.submit')}
          </Button>
          <Button asChild variant="outline" size="touch">
            <Link to="/trips">{t('common.cancel')}</Link>
          </Button>
        </div>
      </form>
    </div>
  );
}
