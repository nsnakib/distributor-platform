import type { PortalProduct } from '@distributor/api-client';
import { Button, Card, CardContent, Field, NativeSelect } from '@distributor/ui';
import { ShoppingCart } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QuantityStepper } from '../../components/quantity-stepper';
import { useDisplay } from '../../lib/display';
import { useOnline } from '../../lib/use-online';
import { useCart } from '../cart/use-cart';
import { Availability } from './availability';
import { SchemeBadges } from './scheme-badges';

/** One product row: own price per unit, scheme badges, availability hint, add-to-cart stepper. */
export function ProductCard({ product }: { product: PortalProduct }) {
  const { t } = useTranslation();
  const display = useDisplay();
  const online = useOnline();
  const { quantityOf, setQuantity } = useCart();
  const orderable = product.units.filter((unit) => unit.price !== null);
  const [unitId, setUnitId] = useState(orderable[0]?.id ?? '');
  const unit = orderable.find((candidate) => candidate.id === unitId) ?? orderable[0];
  const quantity = unit ? quantityOf(product.id, unit.id) : 0;
  const out = product.availability === 'OUT';
  const canAdd = Boolean(unit) && !out && online;
  const reason = !unit
    ? t('portal.catalogue.noPrice')
    : out
      ? t('portal.availability.OUT')
      : !online
        ? t('portal.offline.addDisabled')
        : null;

  return (
    <Card>
      <CardContent className="grid gap-3 p-4">
        <div className="grid gap-1">
          <h2 className="text-base leading-snug font-semibold">{product.name}</h2>
          <p className="text-sm text-muted-foreground">
            <span dir="ltr">{product.sku}</span> · {product.categoryName}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {unit?.price ? (
            <p className="text-lg font-semibold">
              {display.money(unit.price)}
              <span className="text-sm font-normal text-muted-foreground"> / {unit.unitName}</span>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">{t('portal.catalogue.noPrice')}</p>
          )}
          <Availability value={product.availability} />
        </div>
        <SchemeBadges schemes={product.schemes} baseUnit={product.baseUnit} />
        {orderable.length > 1 ? (
          <Field label={t('portal.catalogue.unit')}>
            {(control) => (
              <NativeSelect
                {...control}
                className="h-11"
                value={unit?.id ?? ''}
                onChange={(event) => setUnitId(event.target.value)}
              >
                {orderable.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.isBase
                      ? option.unitName
                      : t('portal.catalogue.unitFactor', {
                          unit: option.unitName,
                          factor: option.factorToBase,
                          base: product.baseUnit,
                        })}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        ) : null}
        {quantity > 0 && unit ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <QuantityStepper
              label={product.name}
              value={quantity}
              disabled={!online}
              onChange={(next) => setQuantity(product.id, unit.id, next)}
            />
            <span className="text-sm text-muted-foreground">{t('portal.catalogue.inCart')}</span>
          </div>
        ) : (
          <div className="grid gap-1">
            <Button
              type="button"
              size="touch"
              className="w-full"
              disabled={!canAdd}
              aria-label={t('portal.catalogue.addNamed', { name: product.name })}
              onClick={() => unit && setQuantity(product.id, unit.id, 1)}
            >
              <ShoppingCart aria-hidden="true" />
              {t('portal.catalogue.add')}
            </Button>
            {reason && !canAdd ? <p className="text-xs text-muted-foreground">{reason}</p> : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
