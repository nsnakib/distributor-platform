import {
  getPriceList,
  ifMatch,
  invalidateApiPath,
  isApiError,
  useDeletePriceListItem,
  useGetPriceList,
  useGetProduct,
  useListPriceListItemsInfinite,
  useUpsertPriceListItems,
  type PriceList,
  type PriceListItem,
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
  ConflictDialog,
  DecimalInput,
  ErrorState,
  Input,
  Label,
  NativeSelect,
  PageSkeleton,
  notifySuccess,
  toast,
  useErrorMessage,
  useProblemHandler,
  type ConflictChange,
} from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useBlocker, useParams } from 'react-router';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { useTenantMoney } from '../../lib/tenant-money';
import { PriceListForm } from './price-lists-page';
import { ProductPicker, type PickedProduct } from './product-picker';
import { StatusBadge } from './status-badge';

/** Items per `PUT /price-lists/{id}/items` (contract maximum). */
export const UPSERT_CHUNK = 500;

interface NewRow {
  key: string;
  product: PickedProduct;
  unitId: string;
  unitName: string;
  price: string;
}

const pairKey = (productId: string, unitId: string) => `${productId}:${unitId}`;

function AddPriceRow({ onAdd }: { onAdd: (row: Omit<NewRow, 'key'>) => void }) {
  const { t } = useTranslation();
  const money = useTenantMoney();
  const unitId = useId();
  const priceId = useId();
  const [product, setProduct] = useState<PickedProduct | null>(null);
  const [unit, setUnit] = useState('');
  const [price, setPrice] = useState('');
  const detail = useGetProduct(product?.id ?? '', {
    query: { enabled: product !== null, select: (response) => response.data },
  });
  const units = (detail.data?.units ?? []).filter((u) => u.status === 'ACTIVE');
  const chosenUnit = units.find((u) => u.id === (unit || units.find((x) => x.isBase)?.id));
  const valid = product !== null && chosenUnit !== undefined && money.fromText(price) !== null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!product || !chosenUnit || !valid) return;
    onAdd({ product, unitId: chosenUnit.id, unitName: chosenUnit.unitName, price: price.trim() });
    setProduct(null);
    setUnit('');
    setPrice('');
  };

  return (
    <form
      onSubmit={submit}
      className="grid gap-3 rounded-lg border p-4 md:grid-cols-[2fr_1fr_1fr_auto] md:items-end"
    >
      <ProductPicker
        label={t('priceLists.items.product')}
        value={product}
        onChange={(p) => {
          setProduct(p);
          setUnit('');
        }}
      />
      <div className="grid gap-2">
        <Label htmlFor={unitId}>{t('priceLists.items.unit')}</Label>
        <NativeSelect
          id={unitId}
          value={chosenUnit?.id ?? ''}
          disabled={units.length === 0}
          onChange={(e) => setUnit(e.target.value)}
        >
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.unitName}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-2">
        <Label htmlFor={priceId}>{t('priceLists.items.price')}</Label>
        <DecimalInput
          id={priceId}
          suffix={money.currency}
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
      </div>
      <Button type="submit" variant="outline" disabled={!valid}>
        <Plus aria-hidden="true" />
        {t('priceLists.items.add')}
      </Button>
    </form>
  );
}

/** DW-MD-10: spreadsheet-style prices (product, unit, price) saved in one batch with If-Match. */
function ItemsEditor({ list, canManage }: { list: PriceList; canManage: boolean }) {
  const { t } = useTranslation();
  const money = useTenantMoney();
  const queryClient = useQueryClient();
  const describe = useErrorMessage();
  const handleProblem = useProblemHandler();
  const searchId = useId();
  const [searchDraft, setSearchDraft] = useState('');
  const [q, setQ] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<NewRow[]>([]);
  const [removing, setRemoving] = useState<PriceListItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [rebased, setRebased] = useState<{ forVersion: number; version: number } | null>(null);
  const [conflict, setConflict] = useState<ConflictChange[] | null>(null);

  const query = useListPriceListItemsInfinite(
    list.id,
    { limit: 100, ...(q ? { q } : {}) },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);
  const upsert = useUpsertPriceListItems();
  const remove = useDeletePriceListItem();

  const changed = rows.filter((row) => {
    const text = edits[row.id];
    return text !== undefined && text.trim() !== money.toText(row.priceMinor);
  });
  const invalid =
    changed.some((row) => money.fromText(edits[row.id] ?? '') === null) ||
    added.some((row) => money.fromText(row.price) === null);
  const dirtyCount = changed.length + added.length;
  const version = rebased?.forVersion === list.version ? rebased.version : list.version;

  // Unsaved-changes guard: in-app navigation and closing the tab.
  const blocker = useBlocker(dirtyCount > 0);
  useEffect(() => {
    if (dirtyCount === 0) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirtyCount]);

  const payload = () => {
    const byPair = new Map<string, { productId: string; unitId: string; priceMinor: number }>();
    for (const row of changed) {
      byPair.set(pairKey(row.productId, row.unitId), {
        productId: row.productId,
        unitId: row.unitId,
        priceMinor: money.fromText(edits[row.id] ?? '') ?? 0,
      });
    }
    for (const row of added) {
      byPair.set(pairKey(row.product.id, row.unitId), {
        productId: row.product.id,
        unitId: row.unitId,
        priceMinor: money.fromText(row.price) ?? 0,
      });
    }
    return [...byPair.values()];
  };

  const save = async () => {
    setSaving(true);
    try {
      const items = payload();
      let current = version;
      for (let from = 0; from < items.length; from += UPSERT_CHUNK) {
        const response = await upsert.mutateAsync({
          id: list.id,
          data: { items: items.slice(from, from + UPSERT_CHUNK) },
          headers: { 'If-Match': ifMatch(current) },
        });
        current = response.data.version;
      }
      setEdits({});
      setAdded([]);
      setRebased(null);
      notifySuccess(t('priceLists.items.saved', { count: items.length }));
      await invalidateApiPath(queryClient, '/api/v1/price-lists');
    } catch (error) {
      if (isApiError(error) && error.status === 412) {
        await openConflict();
      } else {
        handleProblem(error);
      }
    } finally {
      setSaving(false);
    }
  };

  /** 412: load the latest prices and list the user's changed rows next to what is saved now. */
  const openConflict = async () => {
    const fresh = flattenPages((await query.refetch()).data);
    const latestPrice = (productId: string, unitId: string) =>
      fresh.find((r) => r.productId === productId && r.unitId === unitId);
    const label = (sku: string, name: string, unit: string) => `${sku} · ${name} (${unit})`;
    const changes: ConflictChange[] = [
      ...changed.map((row) => {
        const latest = latestPrice(row.productId, row.unitId);
        return {
          id: row.id,
          label: label(row.sku, row.productName, row.unitName),
          mine: money.format(money.fromText(edits[row.id] ?? '') ?? 0),
          latest: latest ? money.format(latest.priceMinor) : '—',
          collides: latest !== undefined && latest.priceMinor !== row.priceMinor,
        };
      }),
      ...added.map((row) => {
        const latest = latestPrice(row.product.id, row.unitId);
        return {
          id: row.key,
          label: label(row.product.sku, row.product.name, row.unitName),
          mine: money.format(money.fromText(row.price) ?? 0),
          latest: latest ? money.format(latest.priceMinor) : '—',
          collides: latest !== undefined,
        };
      }),
    ];
    setConflict(changes);
  };

  const reloadLatest = async () => {
    setEdits({});
    setAdded([]);
    setRebased(null);
    setConflict(null);
    await invalidateApiPath(queryClient, '/api/v1/price-lists');
  };

  const keepMine = async () => {
    try {
      const latest = (await getPriceList(list.id)).data;
      setRebased({ forVersion: list.version, version: latest.version });
      setConflict(null);
      toast.info(t('form.keptMine'));
    } catch (error) {
      handleProblem(error);
    }
  };

  const confirmRemove = async () => {
    const item = removing;
    if (!item) return;
    try {
      await remove.mutateAsync({ id: list.id, itemId: item.id });
      setEdits(({ [item.id]: _dropped, ...rest }) => rest);
      notifySuccess(t('priceLists.items.removed'));
      await invalidateApiPath(queryClient, '/api/v1/price-lists');
    } catch (error) {
      handleProblem(error);
    } finally {
      setRemoving(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('priceLists.items.title')}</CardTitle>
        <CardDescription>{t('priceLists.items.description')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {canManage ? (
          <AddPriceRow
            onAdd={(row) =>
              setAdded((current) => [
                ...current.filter(
                  (c) => pairKey(c.product.id, c.unitId) !== pairKey(row.product.id, row.unitId),
                ),
                { ...row, key: crypto.randomUUID() },
              ])
            }
          />
        ) : null}

        {added.length > 0 ? (
          <div className="grid gap-2">
            <h3 className="text-sm font-semibold">
              {t('priceLists.items.pending', { count: added.length })}
            </h3>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <caption className="sr-only">{t('priceLists.items.pendingCaption')}</caption>
                <tbody>
                  {added.map((row) => (
                    <tr key={row.key} className="border-t first:border-t-0">
                      <td className="px-3 py-2">
                        <span dir="ltr" className="text-muted-foreground">
                          {row.product.sku}
                        </span>{' '}
                        {row.product.name}
                      </td>
                      <td className="px-3 py-2" dir="ltr">
                        {row.unitName}
                      </td>
                      <td className="px-3 py-2 text-end" dir="ltr">
                        {row.price}
                      </td>
                      <td className="px-3 py-2 text-end">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t('priceLists.items.discard', { name: row.product.name })}
                          onClick={() => setAdded((c) => c.filter((x) => x.key !== row.key))}
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        <form
          role="search"
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setQ(searchDraft.trim());
          }}
        >
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor={searchId}>{t('priceLists.items.search')}</Label>
            <Input
              id={searchId}
              type="search"
              maxLength={100}
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline">
            {t('common.search')}
          </Button>
        </form>

        {query.isPending ? (
          <PageSkeleton rows={4} />
        ) : query.isError ? (
          <ErrorState
            message={describe(query.error)}
            requestId={query.error.requestId}
            onRetry={() => void query.refetch()}
          />
        ) : rows.length === 0 ? (
          <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            {q ? t('priceLists.items.noMatches') : t('priceLists.items.empty')}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <caption className="sr-only">{t('priceLists.items.title')}</caption>
              <thead className="bg-muted/50">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    {t('priceLists.items.product')}
                  </th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">
                    {t('priceLists.items.unit')}
                  </th>
                  <th scope="col" className="px-3 py-2 text-end font-medium">
                    {t('priceLists.items.price')}
                  </th>
                  <th scope="col" className="w-12 px-2 py-2">
                    <span className="sr-only">{t('table.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const text = edits[row.id] ?? money.toText(row.priceMinor);
                  const isChanged = changed.includes(row);
                  const isInvalid = isChanged && money.fromText(text) === null;
                  return (
                    <tr
                      key={row.id}
                      className={isChanged ? 'border-t bg-warning/10' : 'border-t'}
                      data-changed={isChanged || undefined}
                    >
                      <td className="px-3 py-2">
                        <span dir="ltr" className="text-muted-foreground">
                          {row.sku}
                        </span>{' '}
                        {row.productName}
                      </td>
                      <td className="px-3 py-2" dir="ltr">
                        {row.unitName}
                      </td>
                      <td className="px-3 py-1.5">
                        {canManage ? (
                          <DecimalInput
                            aria-label={t('priceLists.items.priceOf', {
                              name: row.productName,
                              unit: row.unitName,
                            })}
                            aria-invalid={isInvalid || undefined}
                            suffix={money.currency}
                            className="h-9"
                            value={text}
                            onChange={(e) => {
                              const value = e.target.value;
                              setEdits((current) => ({ ...current, [row.id]: value }));
                            }}
                          />
                        ) : (
                          <span className="block text-end" dir="ltr">
                            {money.format(row.priceMinor)}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1 text-end">
                        {canManage ? (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={t('priceLists.items.remove', {
                              name: row.productName,
                              unit: row.unitName,
                            })}
                            onClick={() => setRemoving(row)}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {query.hasNextPage ? (
          <Button
            variant="outline"
            className="justify-self-center"
            loading={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t('common.loadMore')}
          </Button>
        ) : null}

        {canManage ? (
          <div
            className="sticky bottom-16 z-10 flex flex-wrap items-center gap-3 rounded-lg border bg-background p-3 shadow-sm md:bottom-4"
            role="region"
            aria-label={t('priceLists.items.saveBar')}
          >
            <p className="text-sm" role="status">
              {dirtyCount === 0
                ? t('priceLists.items.noChanges')
                : t('priceLists.items.unsaved', { count: dirtyCount })}
            </p>
            {invalid ? (
              <p className="text-sm font-medium text-destructive">{t('validation.money')}</p>
            ) : null}
            <div className="ms-auto flex gap-2">
              <Button
                variant="outline"
                disabled={dirtyCount === 0 || saving}
                onClick={() => {
                  setEdits({});
                  setAdded([]);
                }}
              >
                {t('priceLists.items.discardAll')}
              </Button>
              <Button
                disabled={dirtyCount === 0 || invalid}
                loading={saving}
                onClick={() => void save()}
              >
                {t('priceLists.items.save')}
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        destructive
        title={t('priceLists.items.removeTitle', { name: removing?.productName ?? '' })}
        description={t('priceLists.items.removeBody')}
        confirmLabel={t('priceLists.items.removeConfirm')}
        loading={remove.isPending}
        onConfirm={() => void confirmRemove()}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open && blocker.state === 'blocked') blocker.reset();
        }}
        destructive
        title={t('priceLists.items.leaveTitle')}
        description={t('priceLists.items.leaveBody', { count: dirtyCount })}
        confirmLabel={t('priceLists.items.leave')}
        onConfirm={() => {
          if (blocker.state === 'blocked') blocker.proceed();
        }}
      />
      <ConflictDialog
        open={conflict !== null}
        changes={conflict ?? []}
        onReload={() => void reloadLatest()}
        onKeepMine={() => void keepMine()}
      />
    </Card>
  );
}

const BackLink = () => {
  const { t } = useTranslation();
  return (
    <Button asChild variant="ghost" size="sm">
      <Link to="/master/price-lists">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('priceLists.back')}
      </Link>
    </Button>
  );
};

/** DW-MD-10: price list header and its prices. */
export function PriceListEditorPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const { allowed: canManage = false } = usePermission('pricing.manage');
  const list = useGetPriceList<PriceList>(id, { query: { select: (response) => response.data } });

  if (list.isPending) return <PageSkeleton />;
  if (list.isError) {
    return (
      <div className="grid gap-4">
        <div>
          <BackLink />
        </div>
        <ErrorState
          message={describe(list.error)}
          requestId={list.error.requestId}
          onRetry={list.error.status === 404 ? undefined : () => void list.refetch()}
        />
      </div>
    );
  }
  const data = list.data;
  return (
    <div className="grid gap-6">
      <div>
        <BackLink />
      </div>
      <PageHeader
        title={data.name}
        description={
          <span className="inline-flex items-center gap-2">
            <span dir="ltr">{data.code}</span>
            <StatusBadge status={data.status} />
          </span>
        }
      />
      {canManage ? null : <Alert variant="info">{t('master.readOnly')}</Alert>}
      <Card>
        <CardHeader>
          <CardTitle>{t('priceLists.details')}</CardTitle>
        </CardHeader>
        <CardContent className="max-w-xl">
          <PriceListForm key={data.id} list={data} canManage={canManage} />
        </CardContent>
      </Card>
      <ItemsEditor
        key={`${data.id}`}
        list={data}
        canManage={canManage && data.status === 'ACTIVE'}
      />
    </div>
  );
}
