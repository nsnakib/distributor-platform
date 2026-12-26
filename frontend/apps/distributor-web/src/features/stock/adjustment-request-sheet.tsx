import {
  invalidateApiPath,
  StockAdjustmentRequestReason,
  useRequestStockAdjustment,
} from '@distributor/api-client';
import { FormSheet, notifySuccess, useFieldErrorText } from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useEffect } from 'react';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { requiredText } from '../../lib/zod';
import { SelectField, TextField } from '../master/form-fields';
import { ProductPicker } from '../master/product-picker';
import { ServerError } from '../master/server-error';
import { parseWholeNumber } from './quantity';
import { useProductInfo } from './use-product-info';
import { read, useStockFormProblem } from './stock-errors';
import { UnitQuantityFields } from './unit-quantity';
import { baseOfEntry, defaultUnitId } from './unit-entry';
import { useActiveWarehouses } from './warehouse-options';

const REASONS = Object.values(StockAdjustmentRequestReason);

const schema = z.object({
  warehouseId: z.string().min(1, 'validation.required'),
  productId: z.string().min(1, 'validation.required'),
  direction: z.enum(['IN', 'OUT']),
  unitId: z.string().min(1, 'validation.required'),
  quantity: z.string().refine((value) => (parseWholeNumber(value) ?? 0) >= 1, {
    message: 'validation.positiveInteger',
  }),
  reason: z.enum(StockAdjustmentRequestReason),
  note: requiredText(500),
});
type Values = z.infer<typeof schema>;

export interface AdjustmentPrefill {
  warehouseId?: string | undefined;
  productId?: string | undefined;
}

/**
 * DW-ST-05: ask for a stock correction (FE-4.02). The person chooses "add" or "remove" and a
 * quantity in any unit; the request carries one signed quantity in base units.
 */
export function AdjustmentRequestSheet({
  prefill,
  onClose,
}: {
  prefill: AdjustmentPrefill;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const reportProblem = useStockFormProblem();
  const fieldError = useFieldErrorText();
  const warehouses = useActiveWarehouses();
  const request = useRequestStockAdjustment();
  const idempotency = useFormIdempotencyKey();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      warehouseId: prefill.warehouseId ?? '',
      productId: prefill.productId ?? '',
      direction: 'OUT',
      unitId: '',
      quantity: '',
      reason: 'DAMAGED',
      note: '',
    },
  });
  const [productId, unitId, quantity] = useWatch({
    control: form.control,
    name: ['productId', 'unitId', 'quantity'],
  });
  const product = useProductInfo(productId === '' ? undefined : productId);
  const loaded = product.data;
  const onlyWarehouse = warehouses.options.length === 1 ? warehouses.options[0]?.value : undefined;

  useEffect(() => {
    if (loaded && !form.getValues('unitId')) form.setValue('unitId', defaultUnitId(loaded));
  }, [loaded, form]);
  useEffect(() => {
    if (onlyWarehouse && !form.getValues('warehouseId'))
      form.setValue('warehouseId', onlyWarehouse);
  }, [onlyWarehouse, form]);

  const errorOf = (name: keyof Values) => fieldError(read(form.formState.errors, name));

  const submit = form.handleSubmit(async (values) => {
    const base = baseOfEntry(loaded, values.unitId, values.quantity);
    if (base === null || base < 1) {
      form.setError('quantity', { type: 'validation', message: 'validation.positiveInteger' });
      return;
    }
    const data = {
      warehouseId: values.warehouseId,
      productId: values.productId,
      quantityBase: values.direction === 'OUT' ? -base : base,
      reason: values.reason,
      note: values.note,
    };
    try {
      await request.mutateAsync({
        data,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(data)) },
      });
      idempotency.settle();
      await invalidateApiPath(queryClient, '/api/v1/stock');
      notifySuccess(t('stock.adjustments.requested'));
      onClose();
    } catch (error) {
      idempotency.settle(error);
      reportProblem(error, form.setError);
    }
  });

  return (
    <FormSheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('stock.adjustments.requestTitle')}
      description={t('stock.adjustments.requestBody')}
      formId="adjustment-form"
      submitLabel={t('stock.adjustments.submit')}
      loading={form.formState.isSubmitting}
    >
      <form
        id="adjustment-form"
        noValidate
        onSubmit={(event) => void submit(event)}
        className="grid gap-4 pb-4"
      >
        <ServerError form={form} />
        <SelectField
          form={form}
          name="warehouseId"
          label={t('stock.adjustments.warehouse')}
          placeholder={t('stock.choose')}
          options={warehouses.options}
        />
        <ProductPicker
          label={t('stock.adjustments.product')}
          value={productId && loaded ? { id: loaded.id, sku: loaded.sku, name: loaded.name } : null}
          error={errorOf('productId')}
          onChange={(picked) => {
            form.setValue('productId', picked?.id ?? '', {
              shouldValidate: form.formState.isSubmitted,
            });
            form.setValue('unitId', '');
          }}
        />
        <SelectField
          form={form}
          name="direction"
          label={t('stock.adjustments.direction')}
          options={[
            { value: 'OUT', label: t('stock.adjustments.directionOut') },
            { value: 'IN', label: t('stock.adjustments.directionIn') },
          ]}
        />
        <div className="grid grid-cols-2 items-start gap-3">
          <UnitQuantityFields
            product={loaded}
            unitId={unitId}
            quantity={quantity}
            onUnitChange={(next) => form.setValue('unitId', next, { shouldValidate: true })}
            onQuantityChange={(next) =>
              form.setValue('quantity', next, { shouldValidate: form.formState.isSubmitted })
            }
            unitLabel={t('stock.adjustments.unit')}
            quantityLabel={t('stock.adjustments.quantity')}
            unitError={errorOf('unitId')}
            quantityError={errorOf('quantity')}
          />
        </div>
        <SelectField
          form={form}
          name="reason"
          label={t('stock.adjustments.reason')}
          options={REASONS.map((value) => ({
            value,
            label: t(`stock.reasons.${value}`),
          }))}
        />
        <TextField
          form={form}
          name="note"
          label={t('stock.adjustments.note')}
          hint={t('stock.adjustments.noteHint')}
          maxLength={500}
        />
      </form>
    </FormSheet>
  );
}
