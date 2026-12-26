import {
  getProduct,
  ifMatch,
  invalidateApiPath,
  isApiError,
  listProductUnits,
  useArchiveProduct,
  useArchiveProductUnit,
  useCreateProduct,
  useCreateProductUnit,
  useGetProduct,
  useRestoreProduct,
  useUpdateProduct,
  useUpdateProductUnit,
  type Product,
  type ProductUnit,
  type ProductUnitUpdate,
  type ProductUpdate,
} from '@distributor/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  FormActions,
  FormDialog,
  FormSection,
  PageSkeleton,
  notifySuccess,
  useErrorMessage,
  useProblemHandler,
} from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { mergePatch } from '../../lib/pagination';
import { useVersionedForm } from '../../lib/versioned-form';
import { requiredText } from '../../lib/zod';
import { ArchiveDialog } from './archive-dialog';
import { SelectField, TextField } from './form-fields';
import { useCategoryLookup, useTaxRateLookup } from './lookups';
import { ServerError } from './server-error';
import { StatusBadge } from './status-badge';

const BARCODE_ENTER = (event: React.KeyboardEvent) => {
  // Hardware scanners send Enter after the code: it must not submit the form.
  if (event.key === 'Enter') event.preventDefault();
};

const schema = z.object({
  sku: requiredText(64),
  name: requiredText(200),
  categoryId: z.string().min(1, 'validation.required'),
  barcode: z.string().trim().max(64),
  baseUnit: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{1,8}$/, 'validation.unitCode'),
  taxCategory: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_]{1,32}$/, 'validation.taxCode'),
});
type Values = z.infer<typeof schema>;

const toValues = (product?: Product): Values => ({
  sku: product?.sku ?? '',
  name: product?.name ?? '',
  categoryId: product?.categoryId ?? '',
  barcode: product?.barcode ?? '',
  baseUnit: product?.baseUnit ?? 'PCS',
  taxCategory: product?.taxCategory ?? '',
});

function ProductForm({
  product,
  canManage,
}: {
  product?: Product | undefined;
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const categories = useCategoryLookup();
  const taxRates = useTaxRateLookup();
  const create = useCreateProduct();
  const update = useUpdateProduct();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(product) });
  const taxOptions = [
    ...new Set(taxRates.items.filter((r) => r.status === 'ACTIVE').map((r) => r.categoryCode)),
  ];
  // Keep the current tax category selectable even if its rate was archived since.
  if (product && !taxOptions.includes(product.taxCategory)) taxOptions.push(product.taxCategory);

  const versioned = useVersionedForm<Values, Product>({
    form,
    entity: product,
    toValues,
    fields: [
      { name: 'sku', label: t('products.sku') },
      { name: 'name', label: t('products.name') },
      {
        name: 'categoryId',
        label: t('products.category'),
        format: (value) => categories.byId.get(String(value))?.name ?? String(value),
      },
      { name: 'barcode', label: t('products.barcode') },
      { name: 'taxCategory', label: t('products.taxCategory') },
    ],
    create: async (values) =>
      (
        await create.mutateAsync({
          data: {
            sku: values.sku,
            name: values.name,
            categoryId: values.categoryId,
            baseUnit: values.baseUnit,
            taxCategory: values.taxCategory,
            ...(values.barcode ? { barcode: values.barcode } : {}),
          },
        })
      ).data,
    save: async (changed, version, entity) =>
      (
        await update.mutateAsync({
          id: entity.id,
          data: mergePatch<ProductUpdate>(
            Object.fromEntries(
              Object.entries(changed).map(([key, value]) => [
                key,
                key === 'barcode' && value === '' ? null : value,
              ]),
            ),
          ),
          headers: { 'If-Match': ifMatch(version) },
        })
      ).data,
    reload: async (entity) => (await getProduct(entity.id)).data,
    onSaved: (saved) => {
      void invalidateApiPath(queryClient, '/api/v1/products');
      if (!product) void navigate(`/master/products/${saved.id}`, { replace: true });
    },
  });

  return (
    <>
      <form noValidate onSubmit={(event) => void versioned.submit(event)} className="grid gap-6">
        <ServerError form={form} />
        <FormSection title={t('products.basics')}>
          <TextField
            form={form}
            name="sku"
            label={t('products.sku')}
            dir="ltr"
            maxLength={64}
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="name"
            label={t('products.name')}
            maxLength={200}
            disabled={!canManage}
          />
          <SelectField
            form={form}
            name="categoryId"
            label={t('products.category')}
            placeholder={t('products.chooseCategory')}
            options={categories.items
              .filter((c) => c.status === 'ACTIVE' || c.id === product?.categoryId)
              .map((c) => ({ value: c.id, label: c.name }))}
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="barcode"
            label={t('products.barcode')}
            hint={canManage ? t('products.barcodeHint') : undefined}
            dir="ltr"
            maxLength={64}
            onKeyDown={BARCODE_ENTER}
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="baseUnit"
            label={t('products.baseUnit')}
            hint={product ? t('products.baseUnitLocked') : t('products.baseUnitHint')}
            dir="ltr"
            maxLength={8}
            disabled={!canManage || product !== undefined}
          />
          {taxRates.items.length > 0 || taxRates.isLoading ? (
            <SelectField
              form={form}
              name="taxCategory"
              label={t('products.taxCategory')}
              hint={t('products.taxCategoryHint')}
              placeholder={t('products.chooseTaxCategory')}
              options={taxOptions.map((code) => ({
                value: code,
                label: `${code} · ${taxRates.items.find((r) => r.categoryCode === code)?.name ?? ''}`,
              }))}
              disabled={!canManage}
            />
          ) : (
            <TextField
              form={form}
              name="taxCategory"
              label={t('products.taxCategory')}
              hint={t('products.taxCategoryHint')}
              dir="ltr"
              maxLength={32}
              disabled={!canManage}
            />
          )}
        </FormSection>
        {canManage ? (
          <FormActions>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {product ? t('common.save') : t('products.create')}
            </Button>
            <Button asChild variant="outline">
              <Link to="/master/products">{t('common.cancel')}</Link>
            </Button>
          </FormActions>
        ) : null}
      </form>
      {versioned.conflictDialog}
    </>
  );
}

const unitSchema = z.object({
  unitName: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_]{1,16}$/, 'validation.unitName'),
  factorToBase: z
    .string()
    .trim()
    .regex(/^\d+$/, 'validation.integer')
    .refine((v) => Number(v) >= 2, 'validation.factorMin'),
  barcode: z.string().trim().max(64),
});
type UnitValues = z.infer<typeof unitSchema>;

const unitValues = (unit?: ProductUnit): UnitValues => ({
  unitName: unit?.unitName ?? '',
  factorToBase: unit ? String(unit.factorToBase) : '',
  barcode: unit?.barcode ?? '',
});

function UnitDialog({
  product,
  unit,
  factorLocked,
  onFactorLocked,
  onClose,
}: {
  product: Product;
  unit?: ProductUnit | undefined;
  factorLocked: boolean;
  onFactorLocked: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const create = useCreateProductUnit();
  const update = useUpdateProductUnit();
  const form = useForm<UnitValues>({
    resolver: zodResolver(unitSchema),
    defaultValues: unitValues(unit),
  });
  const versioned = useVersionedForm<UnitValues, ProductUnit>({
    form,
    entity: unit,
    toValues: unitValues,
    fields: [
      { name: 'unitName', label: t('products.units.name') },
      { name: 'factorToBase', label: t('products.units.factor') },
      { name: 'barcode', label: t('products.barcode') },
    ],
    create: async (values) =>
      (
        await create.mutateAsync({
          id: product.id,
          data: {
            unitName: values.unitName,
            factorToBase: Number(values.factorToBase),
            ...(values.barcode ? { barcode: values.barcode } : {}),
          },
        })
      ).data,
    save: async (changed, version, entity) => {
      try {
        return (
          await update.mutateAsync({
            id: product.id,
            unitId: entity.id,
            data: mergePatch<ProductUnitUpdate>({
              ...(changed.unitName === undefined ? {} : { unitName: changed.unitName }),
              ...(changed.factorToBase === undefined
                ? {}
                : { factorToBase: Number(changed.factorToBase) }),
              ...(changed.barcode === undefined
                ? {}
                : { barcode: changed.barcode === '' ? null : changed.barcode }),
            }),
            headers: { 'If-Match': ifMatch(version) },
          })
        ).data;
      } catch (error) {
        // The factor of a unit that prices use is fixed: lock the field and explain.
        if (isApiError(error) && error.code === 'UNIT_IN_USE') onFactorLocked();
        throw error;
      }
    },
    reload: async (entity) =>
      (await listProductUnits(product.id)).data.items.find(
        (candidate) => candidate.id === entity.id,
      ),
    onSaved: () => {
      void invalidateApiPath(queryClient, '/api/v1/products');
      onClose();
    },
  });
  return (
    <>
      <FormDialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={unit ? t('products.units.editTitle') : t('products.units.addTitle')}
        description={t('products.units.hint', { base: product.baseUnit })}
        formId="unit-form"
        submitLabel={unit ? t('common.save') : t('products.units.add')}
        loading={form.formState.isSubmitting}
      >
        <form
          id="unit-form"
          noValidate
          onSubmit={(event) => void versioned.submit(event)}
          className="grid gap-4"
        >
          <ServerError form={form} />
          <TextField
            form={form}
            name="unitName"
            label={t('products.units.name')}
            dir="ltr"
            maxLength={16}
          />
          <TextField
            form={form}
            name="factorToBase"
            label={t('products.units.factor', { base: product.baseUnit })}
            hint={
              factorLocked
                ? t('products.units.factorLocked')
                : t('products.units.factorHint', { base: product.baseUnit })
            }
            inputMode="numeric"
            dir="ltr"
            disabled={factorLocked}
          />
          <TextField
            form={form}
            name="barcode"
            label={t('products.barcode')}
            dir="ltr"
            maxLength={64}
            onKeyDown={BARCODE_ENTER}
          />
        </form>
      </FormDialog>
      {versioned.conflictDialog}
    </>
  );
}

/** DW-MD-04: units of a product (case = 24 pcs). The base unit is fixed. */
function UnitsCard({ product, canManage }: { product: Product; canManage: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<{ unit?: ProductUnit } | null>(null);
  const [archiving, setArchiving] = useState<ProductUnit | null>(null);
  const [locked, setLocked] = useState<ReadonlySet<string>>(new Set());
  const archive = useArchiveProductUnit();
  const units = (product.units ?? []).filter((unit) => unit.status === 'ACTIVE');
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div className="grid gap-1.5">
          <CardTitle>{t('products.units.title')}</CardTitle>
          <CardDescription>{t('products.units.description')}</CardDescription>
        </div>
        {canManage ? (
          <Button variant="outline" onClick={() => setDialog({})}>
            <Plus aria-hidden="true" />
            {t('products.units.add')}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <caption className="sr-only">{t('products.units.title')}</caption>
            <thead className="bg-muted/50">
              <tr>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {t('products.units.name')}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {t('products.units.conversion')}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {t('products.barcode')}
                </th>
                <th scope="col" className="px-3 py-2">
                  <span className="sr-only">{t('table.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {units.map((unit) => (
                <tr key={unit.id} className="border-t">
                  <td className="px-3 py-2 font-medium" dir="ltr">
                    {unit.unitName}{' '}
                    {unit.isBase ? (
                      <Badge variant="secondary">{t('products.units.base')}</Badge>
                    ) : null}
                  </td>
                  <td className="px-3 py-2" dir="ltr">
                    {unit.isBase
                      ? '—'
                      : `1 ${unit.unitName} = ${unit.factorToBase} ${product.baseUnit}`}
                  </td>
                  <td className="px-3 py-2" dir="ltr">
                    {unit.barcode ?? '—'}
                  </td>
                  <td className="px-3 py-2 text-end">
                    {canManage && !unit.isBase ? (
                      <span className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t('products.units.edit', { name: unit.unitName })}
                          onClick={() => setDialog({ unit })}
                        >
                          {t('common.edit')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t('products.units.archive', { name: unit.unitName })}
                          onClick={() => setArchiving(unit)}
                        >
                          {t('common.archive')}
                        </Button>
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
      {dialog ? (
        <UnitDialog
          key={dialog.unit?.id ?? 'new'}
          product={product}
          unit={dialog.unit}
          factorLocked={dialog.unit ? locked.has(dialog.unit.id) : false}
          onFactorLocked={() => dialog.unit && setLocked(new Set(locked).add(dialog.unit.id))}
          onClose={() => setDialog(null)}
        />
      ) : null}
      <ArchiveDialog
        open={archiving !== null}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
        title={t('products.units.archiveTitle', { name: archiving?.unitName ?? '' })}
        description={t('products.units.archiveBody')}
        confirmLabel={t('common.archive')}
        run={() => archive.mutateAsync({ id: product.id, unitId: archiving?.id ?? '' })}
        onDone={() => {
          notifySuccess(t('master.archived'));
          void invalidateApiPath(queryClient, '/api/v1/products');
        }}
      />
    </Card>
  );
}

function StatusCard({ product, canManage }: { product: Product; canManage: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const archive = useArchiveProduct();
  const restore = useRestoreProduct();
  const [confirm, setConfirm] = useState(false);
  const archived = product.status === 'ARCHIVED';
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('master.status')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <StatusBadge status={product.status} />
        {canManage ? (
          archived ? (
            <Button
              variant="outline"
              onClick={() =>
                void restore
                  .mutateAsync({ id: product.id })
                  .then(() => {
                    notifySuccess(t('master.restored'));
                    return invalidateApiPath(queryClient, '/api/v1/products');
                  })
                  .catch((error: unknown) => handleProblem(error))
              }
            >
              {t('common.restore')}
            </Button>
          ) : (
            <Button variant="destructive" onClick={() => setConfirm(true)}>
              {t('common.archive')}
            </Button>
          )
        ) : null}
      </CardContent>
      <ArchiveDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('products.archiveTitle', { name: product.name })}
        description={t('products.archiveBody')}
        confirmLabel={t('common.archive')}
        run={() => archive.mutateAsync({ id: product.id })}
        onDone={() => {
          notifySuccess(t('master.archived'));
          void invalidateApiPath(queryClient, '/api/v1/products');
        }}
      />
    </Card>
  );
}

const BackLink = () => {
  const { t } = useTranslation();
  return (
    <Button asChild variant="ghost" size="sm">
      <Link to="/master/products">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('products.back')}
      </Link>
    </Button>
  );
};

/** DW-MD-04: edit a product (read-only without catalogue.manage). */
export function ProductDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const { allowed: canManage = false } = usePermission('catalogue.manage');
  const product = useGetProduct<Product>(id, { query: { select: (response) => response.data } });

  if (product.isPending) return <PageSkeleton />;
  if (product.isError) {
    return (
      <div className="grid gap-4">
        <div>
          <BackLink />
        </div>
        <ErrorState
          message={describe(product.error)}
          requestId={product.error.requestId}
          onRetry={product.error.status === 404 ? undefined : () => void product.refetch()}
        />
      </div>
    );
  }
  const data = product.data;
  return (
    <div className="grid gap-6">
      <div>
        <BackLink />
      </div>
      <PageHeader title={data.name} description={<span dir="ltr">{data.sku}</span>} />
      {canManage ? null : <Alert variant="info">{t('master.readOnly')}</Alert>}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ProductForm key={data.id} product={data} canManage={canManage} />
        </div>
        <div className="grid content-start gap-6">
          <StatusCard product={data} canManage={canManage} />
        </div>
      </div>
      <UnitsCard product={data} canManage={canManage} />
    </div>
  );
}

/** DW-MD-04: create a product; units are added after the first save. */
export function ProductCreatePage() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-6">
      <div>
        <BackLink />
      </div>
      <PageHeader title={t('products.newTitle')} description={t('products.newBody')} />
      <div className="max-w-3xl">
        <ProductForm canManage />
      </div>
    </div>
  );
}
