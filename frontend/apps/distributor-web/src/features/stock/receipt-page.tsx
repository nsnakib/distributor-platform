import {
  invalidateApiPath,
  useCreateStockReceipt,
  type StockReceipt,
  type StockReceiptRequest,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FormActions,
  FormSection,
  Input,
  notifySuccess,
  useFieldErrorText,
} from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useFieldArray, useForm, useWatch, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { z } from 'zod';
import { PageHeader } from '../../layout/page-header';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { SelectField } from '../master/form-fields';
import { ProductPicker } from '../master/product-picker';
import { ServerError } from '../master/server-error';
import { BaseQuantity, ProductLabel, QuantityBreakdown } from './product-info';
import { useProductInfo } from './use-product-info';
import { parseWholeNumber } from './quantity';
import { read, useStockFormProblem } from './stock-errors';
import { UnitQuantityFields } from './unit-quantity';
import { defaultUnitId } from './unit-entry';
import { useActiveWarehouses } from './warehouse-options';

const MAX_LINES = 200;

const lineSchema = z.object({
  productId: z.string().min(1, 'validation.required'),
  sku: z.string(),
  name: z.string(),
  unitId: z.string().min(1, 'validation.required'),
  quantity: z.string().refine((value) => (parseWholeNumber(value) ?? 0) >= 1, {
    message: 'validation.positiveInteger',
  }),
});

const schema = z.object({
  warehouseId: z.string().min(1, 'validation.required'),
  supplierRef: z.string().trim().max(100),
  receivedAt: z.string(),
  lines: z.array(lineSchema).min(1, 'stock.receipt.noLines').max(MAX_LINES),
});
type Values = z.infer<typeof schema>;

const EMPTY: Values = { warehouseId: '', supplierRef: '', receivedAt: '', lines: [] };

/** The request body for the API; lines with an unreadable quantity cannot get this far. */
const toRequest = (values: Values): StockReceiptRequest => ({
  warehouseId: values.warehouseId,
  ...(values.supplierRef ? { supplierRef: values.supplierRef } : {}),
  ...(values.receivedAt ? { receivedAt: new Date(values.receivedAt).toISOString() } : {}),
  lines: values.lines.flatMap((line) => {
    const quantity = parseWholeNumber(line.quantity);
    return quantity === null ? [] : [{ productId: line.productId, unitId: line.unitId, quantity }];
  }),
});

function ReceiptLine({
  form,
  index,
  onRemove,
}: {
  form: UseFormReturn<Values>;
  index: number;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const fieldError = useFieldErrorText();
  const line = useWatch({ control: form.control, name: `lines.${index}` });
  const product = useProductInfo(line.productId);
  const number = index + 1;
  const errors = form.formState.errors;
  const error = (field: 'unitId' | 'quantity') =>
    fieldError(read(errors, `lines.${index}.${field}`));

  // Once the units are known, start with the product's base unit.
  const loaded = product.data;
  useEffect(() => {
    if (loaded && !form.getValues(`lines.${index}.unitId`)) {
      form.setValue(`lines.${index}.unitId`, defaultUnitId(loaded));
    }
  }, [loaded, form, index]);

  return (
    <li className="grid gap-3 rounded-lg border p-3 md:grid-cols-[1fr_8rem_12rem_auto] md:items-start">
      <div className="grid gap-1 pt-1 md:pt-7">
        <span className="text-sm text-muted-foreground">
          {t('stock.receipt.lineNumber', { n: number })}
        </span>
        <span>
          <span dir="ltr" className="text-muted-foreground">
            {line.sku}
          </span>{' '}
          <span className="font-medium">{line.name}</span>
        </span>
      </div>
      <UnitQuantityFields
        product={loaded}
        unitId={line.unitId}
        quantity={line.quantity}
        onUnitChange={(unitId) =>
          form.setValue(`lines.${index}.unitId`, unitId, { shouldValidate: true })
        }
        onQuantityChange={(quantity) =>
          form.setValue(`lines.${index}.quantity`, quantity, {
            shouldValidate: form.formState.isSubmitted,
          })
        }
        unitLabel={t('stock.receipt.lineUnit', { n: number })}
        quantityLabel={t('stock.receipt.lineQuantity', { n: number })}
        unitError={error('unitId')}
        quantityError={error('quantity')}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="md:mt-6"
        aria-label={t('stock.receipt.removeLine', { n: number })}
        onClick={onRemove}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </li>
  );
}

function ReceiptDone({ receipt, onAgain }: { receipt: StockReceipt; onAgain: () => void }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('stock.receipt.doneTitle')}</CardTitle>
        <CardDescription>
          {t('stock.receipt.doneBody', { count: receipt.lines.length })}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <ul className="grid gap-2" aria-label={t('stock.receipt.lines')}>
          {receipt.lines.map((line, index) => (
            <li key={`${line.productId}-${index}`} className="flex flex-wrap justify-between gap-2">
              <ProductLabel productId={line.productId} />
              <span className="grid justify-items-end">
                <BaseQuantity value={line.quantityBase} signed />
                <QuantityBreakdown productId={line.productId} quantityBase={line.quantityBase} />
              </span>
            </li>
          ))}
        </ul>
        <FormActions>
          <Button onClick={onAgain}>{t('stock.receipt.another')}</Button>
          <Button asChild variant="outline">
            <Link to={`/stock/movements?refId=${receipt.receiptId}`}>
              {t('stock.receipt.viewLedger')}
            </Link>
          </Button>
          <Button asChild variant="ghost">
            <Link to="/stock">{t('stock.back')}</Link>
          </Button>
        </FormActions>
      </CardContent>
    </Card>
  );
}

/** DW-ST-03: receive goods into a warehouse (FE-4.02). Needs `stock.receive` (route guard). */
export function StockReceiptPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const reportProblem = useStockFormProblem();
  const fieldError = useFieldErrorText();
  const warehouses = useActiveWarehouses();
  const create = useCreateStockReceipt();
  const idempotency = useFormIdempotencyKey();
  const [posted, setPosted] = useState<StockReceipt | null>(null);
  const [pickerKey, setPickerKey] = useState(0);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const lines = useFieldArray({ control: form.control, name: 'lines' });

  // A single warehouse needs no choice.
  const onlyWarehouse = warehouses.options.length === 1 ? warehouses.options[0]?.value : undefined;
  useEffect(() => {
    if (onlyWarehouse && !form.getValues('warehouseId'))
      form.setValue('warehouseId', onlyWarehouse);
  }, [onlyWarehouse, form]);

  const submit = form.handleSubmit(async (values) => {
    const data = toRequest(values);
    try {
      // One key for this form: a retry after a network error or a 5xx replays, it never posts twice.
      const response = await create.mutateAsync({
        data,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(data)) },
      });
      idempotency.settle();
      await invalidateApiPath(queryClient, '/api/v1/stock');
      notifySuccess(t('stock.receipt.posted'));
      setPosted(response.data);
    } catch (error) {
      idempotency.settle(error);
      reportProblem(error, form.setError);
    }
  });

  const another = () => {
    idempotency.reset();
    form.reset({ ...EMPTY, warehouseId: onlyWarehouse ?? '' });
    setPosted(null);
  };

  const back = (
    <div className="mb-2">
      <Button asChild variant="ghost" size="sm">
        <Link to="/stock">
          <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
          {t('stock.back')}
        </Link>
      </Button>
    </div>
  );

  if (posted) {
    return (
      <>
        {back}
        <PageHeader title={t('stock.receipt.title')} />
        <ReceiptDone receipt={posted} onAgain={another} />
      </>
    );
  }

  const linesError =
    form.formState.errors.lines?.root?.message ?? form.formState.errors.lines?.message;
  return (
    <>
      {back}
      <PageHeader title={t('stock.receipt.title')} description={t('stock.receipt.description')} />
      <form noValidate onSubmit={(event) => void submit(event)} className="grid max-w-4xl gap-6">
        <ServerError form={form} />
        {warehouses.canRead ? null : <Alert variant="warning">{t('stock.needWarehouses')}</Alert>}
        <FormSection title={t('stock.receipt.details')}>
          <SelectField
            form={form}
            name="warehouseId"
            label={t('stock.receipt.warehouse')}
            placeholder={t('stock.choose')}
            options={warehouses.options}
          />
          <Field label={t('stock.receipt.receivedAt')} hint={t('stock.receipt.receivedAtHint')}>
            {(control) => (
              <Input
                {...control}
                type="datetime-local"
                dir="ltr"
                {...form.register('receivedAt')}
              />
            )}
          </Field>
          <Field label={t('stock.receipt.supplierRef')} hint={t('stock.receipt.supplierRefHint')}>
            {(control) => <Input {...control} maxLength={100} {...form.register('supplierRef')} />}
          </Field>
        </FormSection>
        <section aria-labelledby="receipt-lines" className="grid gap-3">
          <h2 id="receipt-lines" className="text-base font-semibold">
            {t('stock.receipt.lines')}
          </h2>
          {lines.fields.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('stock.receipt.noLinesYet')}</p>
          ) : (
            <ul className="grid gap-3" aria-label={t('stock.receipt.lines')}>
              {lines.fields.map((field, index) => (
                <ReceiptLine
                  key={field.id}
                  form={form}
                  index={index}
                  onRemove={() => lines.remove(index)}
                />
              ))}
            </ul>
          )}
          {lines.fields.length < MAX_LINES ? (
            <div className="max-w-md">
              <ProductPicker
                key={pickerKey}
                label={t('stock.receipt.addProduct')}
                value={null}
                onChange={(picked) => {
                  if (!picked) return;
                  lines.append({
                    productId: picked.id,
                    sku: picked.sku,
                    name: picked.name,
                    unitId: '',
                    quantity: '',
                  });
                  setPickerKey((key) => key + 1);
                }}
              />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t('stock.receipt.maxLines')}</p>
          )}
          {linesError ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {fieldError({ message: linesError })}
            </p>
          ) : null}
        </section>
        <FormActions>
          <Button type="submit" loading={form.formState.isSubmitting}>
            <Plus aria-hidden="true" />
            {t('stock.receipt.submit')}
          </Button>
          <Button asChild variant="ghost">
            <Link to="/stock">{t('common.cancel')}</Link>
          </Button>
        </FormActions>
      </form>
    </>
  );
}
