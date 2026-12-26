import { useGetPortalOrder, type PortalOrder } from '@distributor/api-client';
import { Alert, Button, Card, CardContent } from '@distributor/ui';
import { CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import { QueryGate } from '../../components/query-gate';
import { useDisplay } from '../../lib/display';
import { OrderStatusChip } from '../orders/status';

interface PlacedState {
  order?: PortalOrder;
  names?: Record<string, string>;
}

/** RP-CHK-02: the order number, its status, what happens next, and any lines that were reduced. */
export function OrderPlacedPage() {
  const { id = '' } = useParams();
  const state = (useLocation().state ?? {}) as PlacedState;
  // A reload loses the in-memory result of the checkout call; the order itself is read again.
  const order = useGetPortalOrder(id, {
    query: { enabled: !state.order, select: (response) => response.data },
  });
  if (state.order) return <Placed order={state.order} names={state.names ?? {}} />;
  return <QueryGate query={order}>{(data) => <Placed order={data} names={{}} />}</QueryGate>;
}

function Placed({ order, names }: { order: PortalOrder; names: Record<string, string> }) {
  const { t } = useTranslation();
  const display = useDisplay();
  const reduced = order.reducedLines ?? [];
  const nameOf = (productId: string) =>
    names[productId] ?? order.lines.find((line) => line.productId === productId)?.productName ?? '';
  const underReview = order.displayStatus === 'UNDER_REVIEW';
  const freeReduced = order.warnings.some((warning) => warning.code === 'FREE_GOODS_REDUCED');
  return (
    <div className="grid gap-4">
      <div className="grid justify-items-center gap-2 text-center">
        <CheckCircle2 className="size-12 text-success" aria-hidden="true" />
        <h1 className="text-2xl font-semibold">{t('portal.placed.title')}</h1>
        <p className="text-muted-foreground">
          {t('portal.placed.orderNumber')}{' '}
          <span dir="ltr" className="font-semibold text-foreground">
            {order.orderNo ?? ''}
          </span>
        </p>
        <OrderStatusChip order={order} />
      </div>

      {underReview ? <Alert variant="info">{t('portal.placed.underReview')}</Alert> : null}

      {reduced.length > 0 ? (
        <Alert variant="warning" role="alert" title={t('portal.placed.reducedTitle')}>
          <ul className="grid gap-1">
            {reduced.map((line) => (
              <li key={line.productId} className="font-medium text-foreground">
                {t('portal.placed.reducedLine', {
                  name: nameOf(line.productId),
                  wanted: display.number(line.requestedBase),
                  got: display.number(line.availableBase),
                })}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {freeReduced ? <Alert variant="info">{t('portal.placed.freeReduced')}</Alert> : null}

      <Card>
        <CardContent className="grid gap-2 p-4">
          <h2 className="text-base font-semibold">{t('portal.placed.nextTitle')}</h2>
          <ol className="grid list-decimal gap-1 ps-5 text-sm text-muted-foreground">
            <li>{t('portal.placed.next1')}</li>
            <li>{t('portal.placed.next2')}</li>
            <li>{t('portal.placed.next3')}</li>
          </ol>
          <p className="flex justify-between border-t pt-2 font-semibold">
            <span>{t('portal.cart.total')}</span>
            <span>{display.money(order.total)}</span>
          </p>
        </CardContent>
      </Card>

      <Button asChild size="touch">
        <Link to={`/orders/${order.id}`}>{t('portal.placed.track')}</Link>
      </Button>
      <Button asChild variant="outline" size="touch">
        <Link to="/catalogue">{t('portal.placed.continue')}</Link>
      </Button>
    </div>
  );
}
