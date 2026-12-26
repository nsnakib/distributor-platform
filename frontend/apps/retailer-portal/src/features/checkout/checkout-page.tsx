import {
  ApiError,
  getGetPortalCartQueryKey,
  tenantQueryKey,
  usePlacePortalOrder,
  type PortalCart,
  type PortalCheckout,
} from '@distributor/api-client';
import { Alert, Button, Card, CardContent, EmptyState, Field } from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { QueryGate } from '../../components/query-gate';
import { useDisplay } from '../../lib/display';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { useOnline } from '../../lib/use-online';
import { usePortalErrors } from '../../lib/use-portal-errors';
import { useCart } from '../cart/use-cart';
import { ShortageSheet } from './shortage-sheet';
import { shortagesOf, type Shortage } from './shortages';

const NOTE_MAX = 500;

/** RP-CHK-01: review, say how shortages are handled, place the order (once). */
export function CheckoutPage() {
  const { t } = useTranslation();
  const { query } = useCart();
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">{t('portal.checkout.title')}</h1>
      <QueryGate query={query}>{(cart) => <CheckoutForm cart={cart} />}</QueryGate>
    </div>
  );
}

function CheckoutForm({ cart }: { cart: PortalCart }) {
  const { t } = useTranslation();
  const display = useDisplay();
  const online = useOnline();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = usePortalErrors();
  const place = usePlacePortalOrder();
  const idempotency = useFormIdempotencyKey();
  const [note, setNote] = useState('');
  const [reduce, setReduce] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [unsure, setUnsure] = useState(false);
  const [shortages, setShortages] = useState<Shortage[] | null>(null);

  const refreshCart = () =>
    queryClient.invalidateQueries({ queryKey: tenantQueryKey(getGetPortalCartQueryKey()) });

  const submit = async (options: { reduceToAvailable: boolean }) => {
    setProblem(null);
    setUnsure(false);
    setShortages(null);
    const data: PortalCheckout = {
      cartVersion: cart.version,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(options.reduceToAvailable ? { reduceToAvailable: true } : {}),
    };
    try {
      // The key is made once per attempt and reused while the outcome is unknown (network drop).
      const response = await place.mutateAsync({
        data,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(data)) },
      });
      idempotency.settle();
      void refreshCart();
      const names = Object.fromEntries(
        cart.lines.map((line) => [line.productId, line.productName]),
      );
      await navigate(`/orders/${response.data.id}/placed`, {
        state: { order: response.data, names },
      });
    } catch (error) {
      idempotency.settle(error);
      if (!(error instanceof ApiError)) return setProblem(message(error));
      if (error.code === 'STOCK_INSUFFICIENT') {
        const found = shortagesOf(error, cart);
        if (found.length > 0) return setShortages(found);
      }
      if (error.code === 'CART_VERSION_CONFLICT' || error.code === 'CART_EMPTY') void refreshCart();
      if (error.status === 0 || error.status >= 500 || error.status === 429) setUnsure(true);
      setProblem(message(error));
    }
  };

  if (cart.lines.length === 0) {
    return (
      <EmptyState
        title={t('portal.cart.emptyTitle')}
        description={t('errors.codes.CART_EMPTY')}
        action={
          <Button asChild size="touch">
            <Link to="/catalogue">{t('portal.cart.browse')}</Link>
          </Button>
        }
      />
    );
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit({ reduceToAvailable: reduce });
  };

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <Card>
        <CardContent className="grid gap-3 p-4">
          <h2 className="text-base font-semibold">{t('portal.checkout.summary')}</h2>
          <ul className="grid gap-1.5 text-sm">
            {cart.lines.map((line) => (
              <li key={`${line.productId}:${line.unitId}`} className="flex justify-between gap-3">
                <span>
                  {line.productName} × {display.number(line.quantity)} {line.unitName}
                </span>
                <span className="shrink-0">{display.money(line.lineTotal)}</span>
              </li>
            ))}
            {cart.freeLines.map((free) => (
              <li
                key={`free:${free.productId}:${free.unitId}`}
                className="flex justify-between gap-3 text-success"
              >
                <span>
                  {t('portal.cart.freeLine', {
                    qty: display.number(free.quantity),
                    name: free.productName,
                  })}
                </span>
              </li>
            ))}
          </ul>
          <p className="flex justify-between border-t pt-2 text-base font-semibold">
            <span>{t('portal.cart.total')}</span>
            <span>{display.money(cart.totals.total)}</span>
          </p>
          {cart.pricesIncludeTax ? (
            <p className="text-xs text-muted-foreground">{t('portal.cart.taxIncluded')}</p>
          ) : null}
        </CardContent>
      </Card>

      <Field
        label={t('portal.checkout.note')}
        hint={t('portal.checkout.noteHint', { max: NOTE_MAX })}
      >
        {(control) => (
          <textarea
            {...control}
            rows={3}
            maxLength={NOTE_MAX}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          />
        )}
      </Field>

      <div className="flex items-start gap-3 rounded-lg border bg-background p-3">
        <input
          id="reduce-to-available"
          type="checkbox"
          className="mt-1 size-6 shrink-0"
          checked={reduce}
          onChange={(event) => setReduce(event.target.checked)}
          aria-describedby="reduce-hint"
        />
        <div className="grid gap-0.5">
          <label htmlFor="reduce-to-available" className="font-medium">
            {t('portal.checkout.reduceLabel')}
          </label>
          <span id="reduce-hint" className="text-sm text-muted-foreground">
            {t('portal.checkout.reduceHint')}
          </span>
        </div>
      </div>

      {shortages ? (
        <ShortageSheet
          shortages={shortages}
          busy={place.isPending}
          onOrderAvailable={() => {
            setReduce(true);
            void submit({ reduceToAvailable: true });
          }}
        />
      ) : null}
      {problem && !shortages ? <Alert variant="destructive">{problem}</Alert> : null}
      {unsure ? <Alert variant="info">{t('portal.checkout.unsure')}</Alert> : null}
      {!online ? <Alert variant="warning">{t('portal.offline.checkoutDisabled')}</Alert> : null}

      <Button
        type="submit"
        size="touch"
        className="w-full"
        loading={place.isPending}
        disabled={!online}
      >
        {unsure ? t('portal.checkout.tryAgain') : t('portal.checkout.place')}
      </Button>
      <Button asChild variant="outline" size="touch">
        <Link to="/cart">{t('portal.checkout.editCart')}</Link>
      </Button>
    </form>
  );
}
