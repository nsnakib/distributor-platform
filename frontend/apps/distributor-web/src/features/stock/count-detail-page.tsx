import {
  invalidateApiPath,
  useGetStockCount,
  useReplaceStockCountLines,
  useSubmitStockCount,
  type Product,
  type StockCount,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  ErrorState,
  PageSkeleton,
  notifySuccess,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Save, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { ProductPicker } from '../master/product-picker';
import { CountStatusBadge } from './adjustment-status-badge';
import { PersonName } from './people';
import { useUserNames } from './use-user-names';
import { BaseQuantity, DateTimeText, ProductLabel, QuantityBreakdown } from './product-info';
import { useProductInfo } from './use-product-info';
import { useStockErrorMessage } from './stock-errors';
import { UnitQuantityFields } from './unit-quantity';
import { baseOfEntry, defaultUnitId } from './unit-entry';
import { useActiveWarehouses } from './warehouse-options';

/**
 * What the counter typed for one product. `unitId` empty means "the base unit"; `base` is the
 * quantity in base units (`null` while the text is empty or not a whole number).
 */
interface Entry {
  unitId: string;
  text: string;
  base: number | null;
}

type Entries = Record<string, Entry>;

const entriesOf = (count: StockCount): Entries =>
  Object.fromEntries(
    count.lines.map((line) => [
      line.productId,
      {
        unitId: '',
        text: line.countedBase === null ? '' : String(line.countedBase),
        base: line.countedBase,
      },
    ]),
  );

/** A line that has text which is not a whole number. */
const isInvalid = (entry: Entry): boolean => entry.text.trim() !== '' && entry.base === null;

function CountLineRow({
  productId,
  entry,
  readOnly,
  onChange,
  onRemove,
}: {
  productId: string;
  entry: Entry;
  readOnly: boolean;
  onChange: (entry: Entry) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const product = useProductInfo(productId);
  const loaded: Product | undefined = product.data;
  const unitId = entry.unitId || defaultUnitId(loaded);
  const update = (next: { unitId?: string; text?: string }) => {
    const nextUnit = next.unitId ?? unitId;
    const text = next.text ?? entry.text;
    onChange({
      unitId: nextUnit,
      text,
      base: text.trim() === '' ? null : baseOfEntry(loaded, nextUnit, text),
    });
  };
  const name = loaded?.name ?? '';
  return (
    <li className="grid gap-3 rounded-lg border p-3 md:grid-cols-[1fr_10rem_14rem_auto] md:items-start">
      <div className="pt-1 md:pt-7">
        <ProductLabel productId={productId} />
      </div>
      <UnitQuantityFields
        product={loaded}
        unitId={unitId}
        quantity={entry.text}
        onUnitChange={(next) => update({ unitId: next })}
        onQuantityChange={(next) => update({ text: next })}
        disabled={readOnly}
        unitLabel={t('stock.counts.lineUnit', { name })}
        quantityLabel={t('stock.counts.lineQuantity', { name })}
        quantityError={isInvalid(entry) && loaded ? t('validation.integer') : undefined}
      />
      {readOnly ? null : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="md:mt-6"
          aria-label={t('stock.counts.removeLine', { name })}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      )}
    </li>
  );
}

/** The counter's view while the count is a DRAFT: no system quantities anywhere. */
function CountEditor({ count, canEdit }: { count: StockCount; canEdit: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const message = useStockErrorMessage();
  const replace = useReplaceStockCountLines();
  const submit = useSubmitStockCount();
  const idempotency = useFormIdempotencyKey();
  const [entries, setEntries] = useState<Entries>(() => entriesOf(count));
  const [pickerKey, setPickerKey] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const productIds = Object.keys(entries);
  const counted = Object.entries(entries).flatMap(([productId, entry]) =>
    entry.base === null ? [] : [{ productId, countedBase: entry.base }],
  );
  const hasInvalid = Object.values(entries).some(isInvalid);
  const busy = replace.isPending || submit.isPending;

  const setEntry = (productId: string, entry: Entry) => {
    setEntries((current) => ({ ...current, [productId]: entry }));
    setDirty(true);
  };
  const remove = (productId: string) => {
    setEntries((current) =>
      Object.fromEntries(Object.entries(current).filter(([id]) => id !== productId)),
    );
    setDirty(true);
  };

  const save = async (): Promise<boolean> => {
    setProblem(null);
    try {
      await replace.mutateAsync({ id: count.id, data: { lines: counted } });
      setDirty(false);
      await invalidateApiPath(queryClient, '/api/v1/stock/counts');
      return true;
    } catch (error) {
      setProblem(message(error));
      return false;
    }
  };

  const saveOnly = async () => {
    if (await save()) notifySuccess(t('stock.counts.saved'));
  };

  const submitCount = async () => {
    setConfirming(false);
    if (!(await save())) return;
    try {
      await submit.mutateAsync({
        id: count.id,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(counted)) },
      });
      idempotency.settle();
      await invalidateApiPath(queryClient, '/api/v1/stock');
      notifySuccess(t('stock.counts.submittedToast'));
    } catch (error) {
      idempotency.settle(error);
      setProblem(message(error));
    }
  };

  return (
    <div className="grid gap-4">
      <Alert variant="info" title={t('stock.counts.blindTitle')}>
        {t('stock.counts.blindBody')}
      </Alert>
      {problem ? <Alert variant="destructive">{problem}</Alert> : null}
      {productIds.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('stock.counts.noLinesYet')}</p>
      ) : (
        <ul className="grid gap-3" aria-label={t('stock.counts.lines')}>
          {productIds.map((productId) => {
            const entry = entries[productId];
            return entry ? (
              <CountLineRow
                key={productId}
                productId={productId}
                entry={entry}
                readOnly={!canEdit}
                onChange={(next) => setEntry(productId, next)}
                onRemove={() => remove(productId)}
              />
            ) : null;
          })}
        </ul>
      )}
      {canEdit ? (
        <>
          <div className="max-w-md">
            <ProductPicker
              key={pickerKey}
              label={t('stock.counts.addProduct')}
              value={null}
              onChange={(picked) => {
                if (!picked) return;
                setEntries((current) =>
                  picked.id in current
                    ? current
                    : { ...current, [picked.id]: { unitId: '', text: '', base: null } },
                );
                setDirty(true);
                setPickerKey((key) => key + 1);
              }}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              loading={replace.isPending && !submit.isPending}
              disabled={busy || hasInvalid || !dirty}
              onClick={() => void saveOnly()}
            >
              <Save aria-hidden="true" />
              {t('stock.counts.save')}
            </Button>
            <Button
              loading={submit.isPending}
              disabled={busy || hasInvalid || counted.length === 0}
              onClick={() => setConfirming(true)}
            >
              <Send aria-hidden="true" />
              {t('stock.counts.submit')}
            </Button>
          </div>
        </>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('stock.counts.submitTitle')}
        description={t('stock.counts.submitBody', { count: counted.length })}
        confirmLabel={t('stock.counts.submit')}
        onConfirm={() => void submitCount()}
      />
    </div>
  );
}

/** After submit: counted against system quantity; each difference is a pending adjustment. */
function CountResult({ count }: { count: StockCount }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const differing = count.lines.filter((line) => (line.varianceBase ?? 0) !== 0).length;
  return (
    <div className="grid gap-4">
      <Alert variant={differing > 0 ? 'warning' : 'success'}>
        {count.status === 'CLOSED'
          ? t('stock.counts.closedBody')
          : differing > 0
            ? t('stock.counts.submittedBody', { count: differing })
            : t('stock.counts.noVariance')}
      </Alert>
      {differing > 0 ? (
        <div>
          <Button asChild variant="outline">
            <Link to="/stock/adjustments?status=PENDING">
              {t('stock.counts.reviewAdjustments')}
            </Link>
          </Button>
        </div>
      ) : null}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('stock.counts.results')}</caption>
          <thead className="bg-muted/50 text-start">
            <tr>
              <th scope="col" className="p-3 text-start font-medium">
                {t('stock.counts.product')}
              </th>
              <th scope="col" className="p-3 text-end font-medium">
                {t('stock.counts.counted')}
              </th>
              <th scope="col" className="p-3 text-end font-medium">
                {t('stock.counts.system')}
              </th>
              <th scope="col" className="p-3 text-end font-medium">
                {t('stock.counts.variance')}
              </th>
            </tr>
          </thead>
          <tbody>
            {count.lines.map((line) => (
              <tr key={line.productId} className="border-t">
                <td className="p-3">
                  <ProductLabel productId={line.productId} />
                </td>
                <td className="p-3 text-end">
                  {line.countedBase === null ? (
                    '—'
                  ) : (
                    <div className="grid justify-items-end">
                      <BaseQuantity value={line.countedBase} />
                      <QuantityBreakdown
                        productId={line.productId}
                        quantityBase={line.countedBase}
                      />
                    </div>
                  )}
                </td>
                <td className="p-3 text-end">
                  {line.systemQty === null ? '—' : formatters.number(line.systemQty)}
                </td>
                <td className="p-3 text-end">
                  {line.varianceBase === null ? (
                    '—'
                  ) : (
                    <div className="grid justify-items-end">
                      <span
                        className={
                          line.varianceBase === 0
                            ? 'text-muted-foreground'
                            : line.varianceBase < 0
                              ? 'font-medium text-destructive'
                              : 'font-medium text-success'
                        }
                      >
                        <BaseQuantity value={line.varianceBase} signed />
                      </span>
                      <QuantityBreakdown
                        productId={line.productId}
                        quantityBase={line.varianceBase}
                      />
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** DW-ST-07: count one warehouse (FE-4.03). */
export function StockCountDetailPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const describe = useErrorMessage();
  const names = useUserNames();
  const warehouses = useActiveWarehouses();
  const { allowed: canEdit = false } = usePermission('stock.adjust.request');
  const query = useGetStockCount(id, { query: { select: (response) => response.data } });
  const count = query.data;

  return (
    <>
      <div className="mb-2">
        <Button asChild variant="ghost" size="sm">
          <Link to="/stock/counts">
            <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
            {t('stock.counts.back')}
          </Link>
        </Button>
      </div>
      {query.isPending ? <PageSkeleton rows={4} /> : null}
      {query.isError ? (
        <ErrorState message={describe(query.error)} onRetry={() => void query.refetch()} />
      ) : null}
      {count ? (
        <>
          <PageHeader
            title={t('stock.counts.detailTitle', { number: count.countNo })}
            description={warehouses.byId.get(count.warehouseId)?.name}
            actions={<CountStatusBadge status={count.status} />}
          />
          <Card className="mb-4">
            <CardHeader>
              <CardTitle>{t('stock.counts.about')}</CardTitle>
              <CardDescription>{count.note ?? t('stock.counts.noNote')}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <span>
                {t('stock.counts.countedBy')}: <PersonName userId={count.countedBy} names={names} />
              </span>
              <span>
                {t('stock.counts.created')}: <DateTimeText value={count.createdAt} />
              </span>
              {count.submittedAt ? (
                <span>
                  {t('stock.counts.submitted')}: <DateTimeText value={count.submittedAt} />
                </span>
              ) : null}
            </CardContent>
          </Card>
          {count.status === 'DRAFT' ? (
            <CountEditor key={count.id} count={count} canEdit={canEdit} />
          ) : (
            <CountResult count={count} />
          )}
        </>
      ) : null}
    </>
  );
}
