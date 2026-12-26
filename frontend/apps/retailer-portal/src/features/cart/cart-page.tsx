import { useClearPortalCart, type PortalCart, type PortalCartLine } from '@distributor/api-client';
import { tenantQueryKey, getGetPortalCartQueryKey } from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  ConfirmDialog,
  EmptyState,
  Badge,
} from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Gift, ShoppingBag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { QuantityStepper } from '../../components/quantity-stepper';
import { QueryGate } from '../../components/query-gate';
import { useDisplay } from '../../lib/display';
import { useOnline } from '../../lib/use-online';
import { usePortalErrors } from '../../lib/use-portal-errors';
import { Availability } from '../catalogue/availability';
import { CartAlert } from './cart-alert';
import { useCart } from './use-cart';

/** RP-CART-01: the server-side cart with its totals, free goods and the way on to checkout. */
export function CartPage() {
  const { t } = useTranslation();
  const cart = useCart();
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">{t('portal.cart.title')}</h1>
      <CartAlert error={cart.error} onDismiss={cart.dismissError} />
      <QueryGate query={cart.query}>
        {(data) => <CartContent cart={data} cartState={cart} />}
      </QueryGate>
    </div>
  );
}

function CartContent({
  cart,
  cartState,
}: {
  cart: PortalCart;
  cartState: ReturnType<typeof useCart>;
}) {
  const { t } = useTranslation();
  const display = useDisplay();
  const online = useOnline();
  const { message } = usePortalErrors();
  const queryClient = useQueryClient();
  const clear = useClearPortalCart();
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const { setQuantity, quantityOf, saving } = cartState;
  // "Order again" leaves products that are no longer orderable out and says how many.
  const skipped = ((useLocation().state ?? {}) as { skipped?: number }).skipped ?? 0;

  if (cart.lines.length === 0 && cart.unavailable.length === 0) {
    return (
      <EmptyState
        title={t('portal.cart.emptyTitle')}
        description={t('portal.cart.emptyBody')}
        action={
          <Button asChild size="touch">
            <Link to="/catalogue">
              <ShoppingBag aria-hidden="true" />
              {t('portal.cart.browse')}
            </Link>
          </Button>
        }
      />
    );
  }

  const canCheckout = cart.lines.length > 0 && !saving && online;
  const emptyCart = async () => {
    setClearError(null);
    try {
      const response = await clear.mutateAsync();
      queryClient.setQueryData(tenantQueryKey(getGetPortalCartQueryKey()), response);
      setConfirmClear(false);
    } catch (error) {
      setClearError(message(error));
    }
  };

  return (
    <>
      {skipped > 0 ? (
        <Alert variant="warning">{t('portal.cart.skipped', { count: skipped })}</Alert>
      ) : null}
      <ul className="grid gap-3">
        {cart.lines.map((line) => (
          <li key={`${line.productId}:${line.unitId}`}>
            <LineCard
              line={line}
              quantity={quantityOf(line.productId, line.unitId)}
              onChange={(next) => setQuantity(line.productId, line.unitId, next)}
              disabled={!online}
            />
          </li>
        ))}
        {cart.freeLines.map((free) => (
          <li key={`free:${free.productId}:${free.unitId}`}>
            <Card className="border-success/40 bg-success/5">
              <CardContent className="flex items-start gap-3 p-4">
                <Gift className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
                <div className="grid gap-0.5">
                  <p className="font-medium">
                    {t('portal.cart.freeLine', {
                      qty: display.number(free.quantity),
                      name: free.productName,
                    })}
                  </p>
                  <p className="text-sm text-muted-foreground">{free.schemeName}</p>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>

      {cart.unavailable.length > 0 ? (
        <section aria-labelledby="unavailable-title" className="grid gap-2">
          <h2 id="unavailable-title" className="text-base font-semibold">
            {t('portal.cart.unavailableTitle')}
          </h2>
          <ul className="grid gap-2">
            {cart.unavailable.map((item) => (
              <li key={`${item.productId}:${item.unitId}`}>
                <Alert variant="warning">
                  <div className="flex items-center justify-between gap-2">
                    <span>{t(`portal.cart.unavailable.${item.reason}`)}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="touch"
                      onClick={() => setQuantity(item.productId, item.unitId, 0)}
                    >
                      {t('portal.cart.remove')}
                    </Button>
                  </div>
                </Alert>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Card>
        <CardContent className="grid gap-2 p-4">
          <h2 className="sr-only">{t('portal.cart.totals')}</h2>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{t('portal.cart.subtotal')}</dt>
            <dd>{display.money(cart.totals.gross)}</dd>
            {cart.totals.discount.amountMinor > 0 ? (
              <>
                <dt className="text-muted-foreground">{t('portal.cart.discount')}</dt>
                <dd className="text-success">−{display.money(cart.totals.discount)}</dd>
              </>
            ) : null}
            {!cart.pricesIncludeTax ? (
              <>
                <dt className="text-muted-foreground">{t('portal.cart.tax')}</dt>
                <dd>{display.money(cart.totals.tax)}</dd>
              </>
            ) : null}
            <dt className="pt-1 text-base font-semibold">{t('portal.cart.total')}</dt>
            <dd className="pt-1 text-lg font-semibold">{display.money(cart.totals.total)}</dd>
          </dl>
          {cart.pricesIncludeTax ? (
            <p className="text-xs text-muted-foreground">{t('portal.cart.taxIncluded')}</p>
          ) : null}
        </CardContent>
      </Card>

      <div aria-live="polite" className="text-sm text-muted-foreground">
        {saving ? t('portal.cart.saving') : ''}
      </div>
      {canCheckout ? (
        <Button asChild size="touch" className="w-full">
          <Link to="/checkout">{t('portal.cart.checkout')}</Link>
        </Button>
      ) : (
        <Button size="touch" className="w-full" disabled>
          {t('portal.cart.checkout')}
        </Button>
      )}
      {!online ? (
        <p className="text-sm text-muted-foreground">{t('portal.offline.checkoutDisabled')}</p>
      ) : null}
      <Button
        type="button"
        variant="ghost"
        size="touch"
        className="text-destructive"
        onClick={() => setConfirmClear(true)}
        disabled={!online}
      >
        <Trash2 aria-hidden="true" />
        {t('portal.cart.clear')}
      </Button>
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title={t('portal.cart.clearTitle')}
        description={clearError ?? t('portal.cart.clearBody')}
        confirmLabel={t('portal.cart.clearConfirm')}
        destructive
        loading={clear.isPending}
        onConfirm={() => void emptyCart()}
      />
    </>
  );
}

function LineCard({
  line,
  quantity,
  onChange,
  disabled,
}: {
  line: PortalCartLine;
  quantity: number;
  onChange: (next: number) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const display = useDisplay();
  return (
    <Card>
      <CardContent className="grid gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="grid gap-0.5">
            <h2 className="font-semibold">{line.productName}</h2>
            <p className="text-sm text-muted-foreground">
              {display.money(line.unitPrice)} / {line.unitName}
            </p>
          </div>
          <p className="shrink-0 font-semibold">{display.money(line.lineTotal)}</p>
        </div>
        {line.scheme && line.discount.amountMinor > 0 ? (
          <Badge variant="success" className="justify-self-start">
            {t('portal.cart.schemeDiscount', {
              name: line.scheme.name,
              amount: display.money(line.discount),
            })}
          </Badge>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <QuantityStepper
            label={line.productName}
            value={quantity}
            disabled={disabled}
            onChange={onChange}
          />
          <Availability value={line.availability} />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="touch"
          className="justify-self-start px-0 text-destructive"
          disabled={disabled}
          aria-label={t('portal.cart.removeNamed', { name: line.productName })}
          onClick={() => onChange(0)}
        >
          <Trash2 aria-hidden="true" />
          {t('portal.cart.remove')}
        </Button>
      </CardContent>
    </Card>
  );
}
