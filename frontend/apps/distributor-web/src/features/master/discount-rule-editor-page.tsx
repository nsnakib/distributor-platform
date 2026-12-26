import {
  getDiscountRule,
  ifMatch,
  invalidateApiPath,
  useCreateDiscountRule,
  useGetDiscountRule,
  useGetProduct,
  useUpdateDiscountRule,
  type DiscountRule,
  type DiscountRuleType,
  type DiscountRuleUpdate,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  ErrorState,
  FormActions,
  FormSection,
  PageSkeleton,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { mergePatch } from '../../lib/pagination';
import { useTenantMoney } from '../../lib/tenant-money';
import { useVersionedForm } from '../../lib/versioned-form';
import { integerText, moneyText, percentText, requiredText } from '../../lib/zod';
import { RULE_TYPES } from './discount-rule-types';
import { OverlapWarning } from './discount-rule-overlap-warning';
import { DecimalField, SelectField, TextField } from './form-fields';
import { useCategoryLookup, usePriceListLookup } from './lookups';
import { useOverlappingRules } from './use-overlapping-rules';
import { ProductPicker, type PickedProduct } from './product-picker';
import { ServerError } from './server-error';
import { StatusBadge } from './status-badge';

/**
 * Form field names are the API property names (`percentBps`, `flatAmountMinor`, `buyQtyBase`, ...),
 * so a `DISCOUNT_RULE_INVALID` pointer such as `/buyQtyBase` lands on the right field. The values
 * are text: percentages and money are converted exactly on submit.
 */
const baseSchema = z.object({
  name: requiredText(),
  type: z.enum(['PERCENT', 'FLAT_PER_UNIT', 'BUY_X_GET_Y']),
  target: z.enum(['product', 'category']),
  productId: z.string(),
  categoryId: z.string(),
  priceListId: z.string(),
  percentBps: z.string(),
  flatAmountMinor: z.string(),
  buyQtyBase: z.string(),
  freeQtyBase: z.string(),
  minQtyBase: integerText({ required: false }),
  validFrom: z.string().min(1, 'validation.required'),
  validTo: z.string(),
  priority: integerText({ required: false, max: 100_000 }),
});
type Values = z.infer<typeof baseSchema>;

const schemaFor = (exponent: number) =>
  baseSchema.superRefine((values, ctx) => {
    const add = (path: keyof Values, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (values.target === 'product' && !values.productId) add('productId', 'validation.required');
    if (values.target === 'category' && !values.categoryId)
      add('categoryId', 'validation.required');
    if (values.type === 'PERCENT') {
      const result = percentText({ min: 1 }).safeParse(values.percentBps);
      if (!result.success || values.percentBps.trim() === '')
        add('percentBps', 'validation.percent');
    }
    if (values.type === 'FLAT_PER_UNIT') {
      const ok = moneyText(exponent).safeParse(values.flatAmountMinor).success;
      if (!ok || values.flatAmountMinor.trim() === '' || Number(values.flatAmountMinor) === 0)
        add('flatAmountMinor', 'validation.moneyPositive');
    }
    if (values.type === 'BUY_X_GET_Y') {
      if (values.target !== 'product') add('categoryId', 'discountRules.errors.buyGetNeedsProduct');
      for (const field of ['buyQtyBase', 'freeQtyBase'] as const) {
        if (!integerText({ min: 1 }).safeParse(values[field]).success)
          add(field, 'validation.positiveInteger');
      }
    }
    if (values.validTo && values.validTo < values.validFrom)
      add('validTo', 'discountRules.errors.validToBefore');
  });

const toValues = (
  rule: DiscountRule | undefined,
  money: ReturnType<typeof useTenantMoney>,
  today: string,
): Values => ({
  name: rule?.name ?? '',
  type: rule?.type ?? 'PERCENT',
  target: rule?.categoryId ? 'category' : 'product',
  productId: rule?.productId ?? '',
  categoryId: rule?.categoryId ?? '',
  priceListId: rule?.priceListId ?? '',
  percentBps: money.percentToText(rule?.percentBps),
  flatAmountMinor: money.toText(rule?.flatAmountMinor),
  buyQtyBase: rule?.buyQtyBase ? String(rule.buyQtyBase) : '',
  freeQtyBase: rule?.freeQtyBase ? String(rule.freeQtyBase) : '',
  minQtyBase: String(rule?.minQtyBase ?? 0),
  validFrom: rule?.validFrom ?? today,
  validTo: rule?.validTo ?? '',
  priority: String(rule?.priority ?? 0),
});

/** What the rule does, in one sentence (live preview). */
function Preview({ values, productName }: { values: Values; productName: string }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const money = useTenantMoney();
  const priceLists = usePriceListLookup();
  const categories = useCategoryLookup();
  const target =
    values.target === 'product'
      ? productName || t('discountRules.preview.aProduct')
      : (categories.byId.get(values.categoryId)?.name ?? t('discountRules.preview.aCategory'));
  const scope = values.priceListId
    ? t('discountRules.preview.onList', {
        name: priceLists.byId.get(values.priceListId)?.name ?? '…',
      })
    : t('discountRules.preview.allRetailers');
  const bps = money.percentFromText(values.percentBps);
  const flat = money.fromText(values.flatAmountMinor);
  const text =
    values.type === 'PERCENT'
      ? t('discountRules.preview.PERCENT', {
          percent: bps === null ? '…' : formatters.percentFromBps(bps),
          target,
          scope,
        })
      : values.type === 'FLAT_PER_UNIT'
        ? t('discountRules.preview.FLAT_PER_UNIT', {
            amount: flat === null ? '…' : money.format(flat),
            target,
            scope,
          })
        : t('discountRules.preview.BUY_X_GET_Y', {
            buy: values.buyQtyBase || '…',
            free: values.freeQtyBase || '…',
            target,
            scope,
          });
  return (
    <p className="rounded-md bg-muted px-3 py-2 text-sm" aria-live="polite">
      <span className="font-medium">{t('discountRules.preview.label')}</span> {text}
    </p>
  );
}

function RuleForm({ rule, canManage }: { rule?: DiscountRule | undefined; canManage: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const money = useTenantMoney();
  const categories = useCategoryLookup();
  const priceLists = usePriceListLookup();
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const create = useCreateDiscountRule();
  const update = useUpdateDiscountRule();
  const initial = (entity?: DiscountRule) => toValues(entity, money, today);
  const form = useForm<Values>({
    resolver: zodResolver(schemaFor(money.exponent)),
    defaultValues: initial(rule),
  });
  const values = useWatch({ control: form.control }) as Values;

  const productQuery = useGetProduct(rule?.productId ?? '', {
    query: { enabled: Boolean(rule?.productId), select: (r) => r.data },
  });
  const [picked, setPicked] = useState<PickedProduct | null>(null);
  const shownProduct: PickedProduct | null =
    values.target === 'product' && values.productId
      ? picked?.id === values.productId
        ? picked
        : productQuery.data?.id === values.productId
          ? { id: productQuery.data.id, sku: productQuery.data.sku, name: productQuery.data.name }
          : null
      : null;

  /** The API wants the parameters of the chosen type only; a switched target clears the other id. */
  const body = (v: Values) => ({
    name: v.name,
    priceListId: v.priceListId === '' ? null : v.priceListId,
    productId: v.target === 'product' ? v.productId : null,
    categoryId: v.target === 'category' ? v.categoryId : null,
    ...(v.type === 'PERCENT' ? { percentBps: money.percentFromText(v.percentBps) } : {}),
    ...(v.type === 'FLAT_PER_UNIT' ? { flatAmountMinor: money.fromText(v.flatAmountMinor) } : {}),
    ...(v.type === 'BUY_X_GET_Y'
      ? { buyQtyBase: Number(v.buyQtyBase), freeQtyBase: Number(v.freeQtyBase) }
      : {}),
    minQtyBase: Number(v.minQtyBase || 0),
    validFrom: v.validFrom,
    validTo: v.validTo === '' ? null : v.validTo,
    priority: Number(v.priority || 0),
  });

  const versioned = useVersionedForm<Values, DiscountRule>({
    form,
    entity: rule,
    toValues: initial,
    fields: [
      { name: 'name', label: t('discountRules.name') },
      { name: 'target', label: t('discountRules.target') },
      { name: 'productId', label: t('discountRules.product') },
      {
        name: 'categoryId',
        label: t('discountRules.category'),
        format: (v) => categories.byId.get(String(v))?.name ?? String(v),
      },
      {
        name: 'priceListId',
        label: t('discountRules.scope'),
        format: (v) => priceLists.byId.get(String(v))?.name ?? t('discountRules.allRetailers'),
      },
      { name: 'percentBps', label: t('discountRules.percent'), format: (v) => `${String(v)}%` },
      { name: 'flatAmountMinor', label: t('discountRules.flatAmount') },
      { name: 'buyQtyBase', label: t('discountRules.buyQty') },
      { name: 'freeQtyBase', label: t('discountRules.freeQty') },
      { name: 'minQtyBase', label: t('discountRules.minQty') },
      { name: 'validFrom', label: t('discountRules.validFrom') },
      { name: 'validTo', label: t('discountRules.validTo') },
      { name: 'priority', label: t('discountRules.priority') },
    ],
    create: async (v) => (await create.mutateAsync({ data: { ...body(v), type: v.type } })).data,
    save: async (changed, version, entity) => {
      // Merge patch with only the changed fields; a changed target sends both ids.
      const full = body(form.getValues());
      const send: Record<string, unknown> = {};
      const map: Record<string, string[]> = {
        name: ['name'],
        target: ['productId', 'categoryId'],
        productId: ['productId', 'categoryId'],
        categoryId: ['productId', 'categoryId'],
        priceListId: ['priceListId'],
        percentBps: ['percentBps'],
        flatAmountMinor: ['flatAmountMinor'],
        buyQtyBase: ['buyQtyBase'],
        freeQtyBase: ['freeQtyBase'],
        minQtyBase: ['minQtyBase'],
        validFrom: ['validFrom'],
        validTo: ['validTo'],
        priority: ['priority'],
      };
      for (const key of Object.keys(changed)) {
        for (const apiKey of map[key] ?? [])
          send[apiKey] = (full as Record<string, unknown>)[apiKey];
      }
      return (
        await update.mutateAsync({
          id: entity.id,
          data: mergePatch<DiscountRuleUpdate>(send),
          headers: { 'If-Match': ifMatch(version) },
        })
      ).data;
    },
    reload: async (entity) => (await getDiscountRule(entity.id)).data,
    onSaved: (saved) => {
      void invalidateApiPath(queryClient, '/api/v1/discount-rules');
      if (!rule) void navigate(`/master/discount-rules/${saved.id}`, { replace: true });
    },
  });

  // Warn (never block) when another active rule competes for the same target, retailers and dates.
  const wouldBeActive = rule === undefined || rule.status === 'ACTIVE';
  const productTarget = values.target === 'product' && values.productId ? values.productId : null;
  const categoryTarget =
    values.target === 'category' && values.categoryId ? values.categoryId : null;
  const overlaps = useOverlappingRules(
    canManage && wouldBeActive && values.validFrom
      ? {
          productId: productTarget,
          categoryId: categoryTarget,
          priceListId: values.priceListId || null,
          validFrom: values.validFrom,
          validTo: values.validTo || null,
        }
      : null,
    rule?.id,
  );

  const type: DiscountRuleType = values.type;
  const disabled = !canManage;
  return (
    <>
      <form noValidate onSubmit={(event) => void versioned.submit(event)} className="grid gap-6">
        <ServerError form={form} />
        <FormSection title={t('discountRules.basics')}>
          <TextField
            form={form}
            name="name"
            label={t('discountRules.name')}
            maxLength={200}
            disabled={disabled}
            className="md:col-span-2"
          />
          <SelectField
            form={form}
            name="type"
            label={t('discountRules.type')}
            hint={rule ? t('discountRules.typeLocked') : t('discountRules.typeHint')}
            options={RULE_TYPES.map((value) => ({
              value,
              label: t(`discountRules.types.${value}`),
            }))}
            disabled={disabled || rule !== undefined}
          />
        </FormSection>

        <FormSection title={t('discountRules.appliesTo')}>
          <SelectField
            form={form}
            name="target"
            label={t('discountRules.target')}
            options={[
              { value: 'product', label: t('discountRules.product') },
              ...(type === 'BUY_X_GET_Y'
                ? []
                : [{ value: 'category', label: t('discountRules.category') }]),
            ]}
            hint={type === 'BUY_X_GET_Y' ? t('discountRules.buyGetProductOnly') : undefined}
            disabled={disabled}
          />
          {values.target === 'product' ? (
            <Controller
              control={form.control}
              name="productId"
              render={({ field, fieldState }) => (
                <ProductPicker
                  label={t('discountRules.product')}
                  value={shownProduct}
                  disabled={disabled}
                  error={fieldState.error?.message ? t(fieldState.error.message) : undefined}
                  onChange={(product) => {
                    setPicked(product);
                    field.onChange(product?.id ?? '');
                  }}
                />
              )}
            />
          ) : (
            <SelectField
              form={form}
              name="categoryId"
              label={t('discountRules.category')}
              placeholder={t('discountRules.chooseCategory')}
              options={categories.items
                .filter((c) => c.status === 'ACTIVE' || c.id === rule?.categoryId)
                .map((c) => ({ value: c.id, label: c.name }))}
              disabled={disabled}
            />
          )}
          <SelectField
            form={form}
            name="priceListId"
            label={t('discountRules.scope')}
            placeholder={t('discountRules.allRetailers')}
            options={priceLists.items
              .filter((p) => p.status === 'ACTIVE' || p.id === rule?.priceListId)
              .map((p) => ({ value: p.id, label: p.name }))}
            disabled={disabled}
          />
        </FormSection>

        <FormSection title={t('discountRules.parameters')}>
          {type === 'PERCENT' ? (
            <DecimalField
              form={form}
              name="percentBps"
              label={t('discountRules.percent')}
              hint={t('discountRules.percentHint')}
              suffix="%"
              disabled={disabled}
            />
          ) : null}
          {type === 'FLAT_PER_UNIT' ? (
            <DecimalField
              form={form}
              name="flatAmountMinor"
              label={t('discountRules.flatAmount')}
              hint={t('discountRules.flatHint')}
              suffix={money.currency}
              disabled={disabled}
            />
          ) : null}
          {type === 'BUY_X_GET_Y' ? (
            <>
              <TextField
                form={form}
                name="buyQtyBase"
                label={t('discountRules.buyQty')}
                hint={t('discountRules.baseUnitsHint')}
                inputMode="numeric"
                dir="ltr"
                disabled={disabled}
              />
              <TextField
                form={form}
                name="freeQtyBase"
                label={t('discountRules.freeQty')}
                hint={t('discountRules.baseUnitsHint')}
                inputMode="numeric"
                dir="ltr"
                disabled={disabled}
              />
            </>
          ) : null}
          <TextField
            form={form}
            name="minQtyBase"
            label={t('discountRules.minQty')}
            hint={t('discountRules.minQtyHint')}
            inputMode="numeric"
            dir="ltr"
            disabled={disabled}
          />
          <TextField
            form={form}
            name="priority"
            label={t('discountRules.priority')}
            hint={t('discountRules.priorityHint')}
            inputMode="numeric"
            dir="ltr"
            disabled={disabled}
          />
        </FormSection>

        <FormSection title={t('discountRules.validity')}>
          <TextField
            form={form}
            name="validFrom"
            type="date"
            dir="ltr"
            label={t('discountRules.validFrom')}
            disabled={disabled}
          />
          <TextField
            form={form}
            name="validTo"
            type="date"
            dir="ltr"
            label={t('discountRules.validTo')}
            hint={t('discountRules.validToHint')}
            disabled={disabled}
          />
        </FormSection>

        <OverlapWarning overlaps={overlaps} />
        <Preview values={values} productName={shownProduct?.name ?? ''} />
        <Alert variant="info">{t('discountRules.selectionHelp')}</Alert>

        {canManage ? (
          <FormActions>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {rule ? t('common.save') : t('discountRules.create')}
            </Button>
            <Button asChild variant="outline">
              <Link to="/master/discount-rules">{t('common.cancel')}</Link>
            </Button>
          </FormActions>
        ) : null}
      </form>
      {versioned.conflictDialog}
    </>
  );
}

const BackLink = () => {
  const { t } = useTranslation();
  return (
    <Button asChild variant="ghost" size="sm">
      <Link to="/master/discount-rules">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('discountRules.back')}
      </Link>
    </Button>
  );
};

/** DW-MD-12: edit a rule; the fields follow the rule type. */
export function DiscountRuleDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const { allowed: canManage = false } = usePermission('pricing.manage');
  const rule = useGetDiscountRule<DiscountRule>(id, {
    query: { select: (response) => response.data },
  });
  if (rule.isPending) return <PageSkeleton />;
  if (rule.isError) {
    return (
      <div className="grid gap-4">
        <div>
          <BackLink />
        </div>
        <ErrorState
          message={describe(rule.error)}
          requestId={rule.error.requestId}
          onRetry={rule.error.status === 404 ? undefined : () => void rule.refetch()}
        />
      </div>
    );
  }
  const data = rule.data;
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <BackLink />
      </div>
      <PageHeader title={data.name} description={<StatusBadge status={data.status} />} />
      {canManage && data.status !== 'ARCHIVED' ? null : (
        <Alert variant="info">{t('master.readOnly')}</Alert>
      )}
      <RuleForm key={data.id} rule={data} canManage={canManage && data.status !== 'ARCHIVED'} />
    </div>
  );
}

export function DiscountRuleCreatePage() {
  const { t } = useTranslation();
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <BackLink />
      </div>
      <PageHeader title={t('discountRules.newTitle')} description={t('discountRules.newBody')} />
      <RuleForm canManage />
    </div>
  );
}
