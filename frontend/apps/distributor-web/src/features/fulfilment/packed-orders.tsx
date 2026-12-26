import { Alert, Checkbox, EmptyState, Label, Skeleton } from '@distributor/ui';
import { useTranslation } from 'react-i18next';
import type { PickableOrder } from './use-packed-orders';

/** Checkbox list of orders to put on a trip, with "select all". */
export function PackedOrderList({
  orders,
  selected,
  flagged,
  disabled = false,
  isLoading,
  onChange,
}: {
  orders: readonly PickableOrder[];
  selected: ReadonlySet<string>;
  /** Orders the API refused (highlighted). */
  flagged: ReadonlySet<string>;
  disabled?: boolean;
  isLoading: boolean;
  onChange: (selected: Set<string>) => void;
}) {
  const { t } = useTranslation();
  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (orders.length === 0) {
    return (
      <EmptyState
        title={t('trips.orders.empty')}
        description={t('trips.orders.emptyBody')}
        className="py-6"
      />
    );
  }
  const allSelected = orders.every((order) => selected.has(order.id));
  const toggle = (id: string, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    onChange(next);
  };
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Checkbox
            id="select-all-orders"
            checked={allSelected}
            disabled={disabled}
            onCheckedChange={(checked) =>
              onChange(checked === true ? new Set(orders.map((order) => order.id)) : new Set())
            }
          />
          <Label htmlFor="select-all-orders">{t('trips.orders.selectAll')}</Label>
        </div>
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {t('trips.orders.selected', { count: selected.size })}
        </span>
      </div>
      <ul className="grid gap-2" aria-label={t('trips.orders.title')}>
        {orders.map((order) => (
          <li
            key={order.id}
            data-state={flagged.has(order.id) ? 'flagged' : undefined}
            className={
              flagged.has(order.id)
                ? 'flex items-center gap-3 rounded-lg border border-destructive p-3'
                : 'flex items-center gap-3 rounded-lg border p-3'
            }
          >
            <Checkbox
              id={`order-${order.id}`}
              checked={selected.has(order.id)}
              disabled={disabled}
              onCheckedChange={(checked) => toggle(order.id, checked === true)}
            />
            <Label htmlFor={`order-${order.id}`} className="flex flex-1 flex-wrap gap-x-3">
              <span dir="ltr" className="font-medium">
                {order.orderNo}
              </span>
              <span className="font-normal text-muted-foreground">{order.retailerName}</span>
            </Label>
            {order.packed ? null : (
              <span className="text-sm font-medium text-destructive">
                {t('trips.orders.notPacked')}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Shown when the orders cannot be listed. */
export function PackedOrdersUnavailable({ canRead }: { canRead: boolean }) {
  const { t } = useTranslation();
  return canRead ? null : <Alert variant="warning">{t('trips.orders.needOrdersRead')}</Alert>;
}
