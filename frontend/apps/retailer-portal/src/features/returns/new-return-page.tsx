import {
  invalidateApiPath,
  useCreatePortalReturn,
  useGetPortalOrder,
  useListPortalOrders,
  type PortalOrderDetail,
  type ReturnCondition,
  type ReturnCreate,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  EmptyState,
  Field,
  focusFirstInvalid,
  NativeSelect,
} from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { QuantityStepper } from '../../components/quantity-stepper';
import { QueryGate } from '../../components/query-gate';
import { useDisplay } from '../../lib/display';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { notifySuccess } from '../../lib/notify';
import { useOnline } from '../../lib/use-online';
import { usePortalErrors } from '../../lib/use-portal-errors';

/** Sent to the distributor as text, so it is the same wording whatever language the retailer reads. */
const REASONS = {
  DAMAGED: 'Damaged',
  EXPIRED: 'Expired',
  WRONG_ITEM: 'Wrong item',
  SHORT_DELIVERED: 'Short delivered',
  OTHER: 'Other',
} as const;
type Reason = keyof typeof REASONS;

/** RP-RET-01: choose a delivered order, then lines, quantities, condition and reason. */
export function NewReturnPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const orderId = params.get('orderId') ?? '';
  const delivered = useListPortalOrders(
    { status: 'DELIVERED', limit: 50 },
    { query: { select: (response) => response.data.items } },
  );
  const partial = useListPortalOrders(
    { status: 'PARTIALLY_DELIVERED', limit: 50 },
    { query: { select: (response) => response.data.items } },
  );
  const orders = [...(delivered.data ?? []), ...(partial.data ?? [])];
  const loaded = delivered.isSuccess && partial.isSuccess;

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">{t('portal.returns.newTitle')}</h1>
      <p className="text-sm text-muted-foreground">{t('portal.returns.pickupNote')}</p>
      {!orderId && loaded && orders.length === 0 ? (
        <EmptyState
          title={t('portal.returns.noDelivered')}
          description={t('portal.returns.noDeliveredBody')}
        />
      ) : (
        <Field label={t('portal.returns.chooseOrder')}>
          {(control) => (
            <NativeSelect
              {...control}
              className="h-12"
              value={orderId}
              onChange={(event) => {
                const next = new URLSearchParams(params);
                if (event.target.value) next.set('orderId', event.target.value);
                else next.delete('orderId');
                setParams(next, { replace: true });
              }}
            >
              <option value="">{t('portal.returns.chooseOrderPlaceholder')}</option>
              {orders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.orderNo ?? order.id}
                </option>
              ))}
              {orderId && !orders.some((order) => order.id === orderId) ? (
                <option value={orderId}>{orderId}</option>
              ) : null}
            </NativeSelect>
          )}
        </Field>
      )}
      {orderId ? <ReturnForm key={orderId} orderId={orderId} /> : null}
    </div>
  );
}

function ReturnForm({ orderId }: { orderId: string }) {
  const order = useGetPortalOrder(orderId, { query: { select: (response) => response.data } });
  return <QueryGate query={order}>{(data) => <ReturnLines order={data} />}</QueryGate>;
}

function ReturnLines({ order }: { order: PortalOrderDetail }) {
  const { t } = useTranslation();
  const display = useDisplay();
  const online = useOnline();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message, fieldErrors } = usePortalErrors();
  const create = useCreatePortalReturn();
  const idempotency = useFormIdempotencyKey();
  const lines = order.lines.filter((line) => !line.isFree);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [conditions, setConditions] = useState<Record<string, ReturnCondition>>({});
  const [reason, setReason] = useState<Reason | ''>('');
  const [errors, setErrors] = useState<{
    lines?: string;
    reason?: string;
    lineErrors: Record<number, string>;
  }>({ lineErrors: {} });
  const [problem, setProblem] = useState<string | null>(null);

  const delivered = order.status === 'DELIVERED' || order.status === 'PARTIALLY_DELIVERED';
  if (!delivered) {
    return <Alert variant="warning">{t('errors.codes.RETURN_ORDER_NOT_DELIVERED')}</Alert>;
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    const chosen = lines.filter((line) => (quantities[line.id] ?? 0) > 0);
    const found: typeof errors = { lineErrors: {} };
    if (chosen.length === 0) found.lines = t('portal.returns.issue.lines');
    if (!reason) found.reason = t('portal.returns.issue.reason');
    setErrors(found);
    if (found.lines || found.reason) {
      focusFirstInvalid(event.currentTarget as HTMLElement);
      return;
    }

    const data: ReturnCreate = {
      orderId: order.id,
      lines: chosen.map((line) => ({
        orderLineId: line.id,
        quantityBase: quantities[line.id] ?? 0,
        condition: conditions[line.id] ?? (reason === 'DAMAGED' ? 'DAMAGED' : 'GOOD'),
      })),
      reason: REASONS[reason as Reason],
    };
    try {
      await create.mutateAsync({
        data,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(data)) },
      });
      idempotency.settle();
      await invalidateApiPath(queryClient, '/api/v1/portal/returns');
      notifySuccess(t('portal.returns.sent'));
      await navigate('/returns', { replace: true });
    } catch (error) {
      idempotency.settle(error);
      const mapped = fieldErrors(error);
      const lineErrors: Record<number, string> = {};
      for (const [field, text] of Object.entries(mapped)) {
        const match = /^lines\.(\d+)\./.exec(field);
        if (match) lineErrors[chosen.findIndex((_, index) => index === Number(match[1]))] = text;
      }
      setErrors({ lineErrors });
      // Window and quantity refusals are plain-words messages (catalogue), shown at the top.
      setProblem(message(error));
    }
  };

  return (
    <form noValidate onSubmit={(event) => void onSubmit(event)} className="grid gap-4">
      <h2 className="text-base font-semibold">{t('portal.returns.whichItems')}</h2>
      <ul className="grid gap-3">
        {lines.map((line) => {
          const chosenIndex = lines
            .filter((candidate) => (quantities[candidate.id] ?? 0) > 0)
            .findIndex((candidate) => candidate.id === line.id);
          return (
            <li key={line.id}>
              <Card>
                <CardContent className="grid gap-3 p-4">
                  <div className="grid gap-0.5">
                    <h3 className="font-semibold">{line.productName}</h3>
                    <p className="text-sm text-muted-foreground">
                      {t('portal.returns.ordered', {
                        qty: display.number(line.quantity),
                        unit: line.unitName,
                        base: display.number(line.quantityBase),
                      })}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <QuantityStepper
                      label={line.productName}
                      value={quantities[line.id] ?? 0}
                      max={line.quantityBase}
                      onChange={(next) =>
                        setQuantities((current) => ({ ...current, [line.id]: next }))
                      }
                    />
                    <span className="text-sm text-muted-foreground">
                      {t('portal.returns.qtyHint')}
                    </span>
                  </div>
                  {(quantities[line.id] ?? 0) > 0 ? (
                    <Field
                      label={t('portal.returns.condition')}
                      error={errors.lineErrors[chosenIndex]}
                    >
                      {(control) => (
                        <NativeSelect
                          {...control}
                          className="h-11"
                          value={conditions[line.id] ?? 'GOOD'}
                          onChange={(event) =>
                            setConditions((current) => ({
                              ...current,
                              [line.id]: event.target.value === 'DAMAGED' ? 'DAMAGED' : 'GOOD',
                            }))
                          }
                        >
                          <option value="GOOD">{t('portal.returns.conditionGood')}</option>
                          <option value="DAMAGED">{t('portal.returns.conditionDamaged')}</option>
                        </NativeSelect>
                      )}
                    </Field>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
      {errors.lines ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {errors.lines}
        </p>
      ) : null}

      <Field label={t('portal.returns.reasonLabel')} error={errors.reason}>
        {(control) => (
          <NativeSelect
            {...control}
            className="h-12"
            value={reason}
            onChange={(event) =>
              setReason(
                (Object.keys(REASONS) as Reason[]).find((key) => key === event.target.value) ?? '',
              )
            }
          >
            <option value="">{t('portal.returns.reasonPlaceholder')}</option>
            {(Object.keys(REASONS) as Reason[]).map((key) => (
              <option key={key} value={key}>
                {t(`portal.returns.reason.${key}`)}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>

      {problem ? <Alert variant="destructive">{problem}</Alert> : null}
      {!online ? <Alert variant="warning">{t('portal.offline.sendDisabled')}</Alert> : null}
      <Button type="submit" size="touch" loading={create.isPending} disabled={!online}>
        {t('portal.returns.submit')}
      </Button>
      <Button asChild variant="outline" size="touch">
        <Link to="/returns">{t('common.cancel')}</Link>
      </Button>
    </form>
  );
}
