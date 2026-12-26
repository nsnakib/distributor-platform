import { Alert, Button } from '@distributor/ui';
import { useTranslation } from 'react-i18next';
import { orderLabel } from './trip-logic';
import type { TripOrderCode } from './fulfilment-errors';

/**
 * A refusal that names orders (TRIP_ORDER_NOT_PACKED and its relatives): says what is wrong, lists
 * the orders by number and offers to take them off the trip.
 */
export function TripOrderProblem({
  code,
  orderIds,
  labels,
  onRemove,
  removeDisabledReason,
  busy = false,
}: {
  code: TripOrderCode;
  orderIds: readonly string[];
  labels: ReadonlyMap<string, string>;
  /** Takes the listed orders off the trip (or out of the selection). */
  onRemove: () => void;
  /** Why removing is not possible (e.g. it would leave the trip empty). */
  removeDisabledReason?: string | undefined;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Alert variant="destructive" title={t(`trips.problem.${code}.title`)}>
      <p>{t(`trips.problem.${code}.body`)}</p>
      <ul className="my-2 list-inside list-disc" aria-label={t('trips.problem.orders')}>
        {orderIds.map((id) => (
          <li key={id} dir="ltr" className="font-medium text-foreground">
            {orderLabel(labels, id)}
          </li>
        ))}
      </ul>
      {removeDisabledReason ? <p>{removeDisabledReason}</p> : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-1 justify-self-start"
        loading={busy}
        disabled={removeDisabledReason !== undefined}
        onClick={onRemove}
      >
        {t('trips.problem.remove', { count: orderIds.length })}
      </Button>
    </Alert>
  );
}
