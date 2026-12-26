import type { TenantSettings } from '@distributor/api-client';
import { Alert, Button, FormActions, FormSection } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import type { BaseSyntheticEvent, ReactNode } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { z } from 'zod';
import { PageHeader } from '../../layout/page-header';
import { useTenantMoney } from '../../lib/tenant-money';
import { integerText, percentText } from '../../lib/zod';
import { CheckboxRow, DecimalField, SelectField, TextField } from '../master/form-fields';
import { usePriceListLookup } from '../master/lookups';
import { ServerError } from '../master/server-error';
import { SettingsLoader } from './settings-loader';
import { useSettingsForm } from './use-settings-form';

/** Layout shared by the settings sections: title, read-only notice, form, save. */
function SectionPage({
  title,
  description,
  canManage,
  submit,
  form,
  conflictDialog,
  children,
}: {
  title: string;
  description: string;
  canManage: boolean;
  submit: (event?: BaseSyntheticEvent) => Promise<void>;
  form: UseFormReturn<never>;
  conflictDialog: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={title} description={description} />
      {canManage ? null : (
        <Alert variant="info" className="mb-4">
          {t('settings.readOnly')}
        </Alert>
      )}
      <form noValidate onSubmit={(event) => void submit(event)} className="grid max-w-3xl gap-8">
        <ServerError form={form} />
        {children}
        {canManage ? (
          <FormActions>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {t('common.save')}
            </Button>
          </FormActions>
        ) : null}
      </form>
      {conflictDialog}
    </>
  );
}

/** A read-only value with its label (name, currency, time zone: set when the workspace is created). */
function ReadOnlyValue({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="grid gap-1">
      <dt className="text-sm font-medium">{label}</dt>
      <dd className="text-sm">{value}</dd>
      {hint ? <dd className="text-sm text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

const trimmedPrefix = z
  .string()
  .trim()
  .regex(/^[A-Z0-9]{1,6}$/, 'validation.prefix');

const generalSchema = z.object({
  goLiveDate: z.string(),
  orderNoPrefix: trimmedPrefix,
  invoiceNoPrefix: trimmedPrefix,
  creditNoteNoPrefix: trimmedPrefix,
  fiscalYearStartMonth: z.string().min(1),
});
type GeneralValues = z.infer<typeof generalSchema>;

const generalValues = (s?: TenantSettings): GeneralValues => ({
  goLiveDate: s?.goLiveDate ?? '',
  orderNoPrefix: s?.orderNoPrefix ?? '',
  invoiceNoPrefix: s?.invoiceNoPrefix ?? '',
  creditNoteNoPrefix: s?.creditNoteNoPrefix ?? '',
  fiscalYearStartMonth: String(s?.fiscalYearStartMonth ?? 1),
});

function GeneralForm({ settings }: { settings: TenantSettings }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const priceLists = usePriceListLookup();
  const { form, versioned, canManage } = useSettingsForm<GeneralValues>({
    settings,
    schema: generalSchema,
    toValues: generalValues,
    fields: [
      { name: 'goLiveDate', label: t('settings.general.goLiveDate') },
      { name: 'orderNoPrefix', label: t('settings.general.orderNoPrefix') },
      { name: 'invoiceNoPrefix', label: t('settings.general.invoiceNoPrefix') },
      { name: 'creditNoteNoPrefix', label: t('settings.general.creditNoteNoPrefix') },
      { name: 'fiscalYearStartMonth', label: t('settings.general.fiscalYearStartMonth') },
    ],
    toPatch: (changed) => ({
      ...(changed.goLiveDate === undefined ? {} : { goLiveDate: changed.goLiveDate || null }),
      ...(changed.orderNoPrefix === undefined ? {} : { orderNoPrefix: changed.orderNoPrefix }),
      ...(changed.invoiceNoPrefix === undefined
        ? {}
        : { invoiceNoPrefix: changed.invoiceNoPrefix }),
      ...(changed.creditNoteNoPrefix === undefined
        ? {}
        : { creditNoteNoPrefix: changed.creditNoteNoPrefix }),
      ...(changed.fiscalYearStartMonth === undefined
        ? {}
        : { fiscalYearStartMonth: Number(changed.fiscalYearStartMonth) }),
    }),
  });
  const defaultList = settings.defaultPriceListId
    ? priceLists.byId.get(settings.defaultPriceListId)
    : undefined;
  const months = Array.from({ length: 12 }, (_, index) => ({
    value: String(index + 1),
    label: new Intl.DateTimeFormat(formatters.locale, { month: 'long' }).format(
      new Date(2026, index, 1),
    ),
  }));
  return (
    <SectionPage
      title={t('settings.general.title')}
      description={t('settings.general.description')}
      canManage={canManage}
      submit={versioned.submit}
      form={form as unknown as UseFormReturn<never>}
      conflictDialog={versioned.conflictDialog}
    >
      <FormSection
        title={t('settings.general.workspace')}
        description={t('settings.general.workspaceHint')}
      >
        <dl className="grid gap-4 md:col-span-2 md:grid-cols-2">
          <ReadOnlyValue label={t('settings.general.name')} value={settings.name} />
          <ReadOnlyValue label={t('settings.general.country')} value={settings.countryCode} />
          <ReadOnlyValue label={t('settings.general.timeZone')} value={settings.timeZone} />
          <ReadOnlyValue
            label={t('settings.general.currency')}
            value={<span dir="ltr">{settings.currency}</span>}
            hint={t('settings.general.currencyHint')}
          />
          <ReadOnlyValue
            label={t('settings.general.defaultPriceList')}
            value={
              settings.defaultPriceListId ? (
                <Link
                  className="text-primary underline-offset-4 hover:underline"
                  to={`/master/price-lists/${settings.defaultPriceListId}`}
                >
                  {defaultList?.name ?? settings.defaultPriceListId}
                </Link>
              ) : (
                t('settings.general.noDefaultPriceList')
              )
            }
            hint={t('settings.general.defaultPriceListHint')}
          />
        </dl>
      </FormSection>
      <FormSection
        title={t('settings.general.numbering')}
        description={t('settings.general.numberingHint')}
      >
        <TextField
          form={form}
          name="orderNoPrefix"
          label={t('settings.general.orderNoPrefix')}
          dir="ltr"
          maxLength={6}
          disabled={!canManage}
        />
        <TextField
          form={form}
          name="invoiceNoPrefix"
          label={t('settings.general.invoiceNoPrefix')}
          dir="ltr"
          maxLength={6}
          disabled={!canManage}
        />
        <TextField
          form={form}
          name="creditNoteNoPrefix"
          label={t('settings.general.creditNoteNoPrefix')}
          dir="ltr"
          maxLength={6}
          disabled={!canManage}
        />
        <SelectField
          form={form}
          name="fiscalYearStartMonth"
          label={t('settings.general.fiscalYearStartMonth')}
          options={months}
          disabled={!canManage}
        />
      </FormSection>
      <FormSection
        title={t('settings.general.goLive')}
        description={t('settings.general.goLiveHint')}
      >
        <TextField
          form={form}
          name="goLiveDate"
          type="date"
          dir="ltr"
          label={t('settings.general.goLiveDate')}
          disabled={!canManage}
        />
      </FormSection>
    </SectionPage>
  );
}

/** DW-SET-01: general settings (the workspace identity is read-only). */
export function GeneralSettingsPage() {
  return <SettingsLoader>{(settings) => <GeneralForm settings={settings} />}</SettingsLoader>;
}

const orderingSchema = z.object({
  manualDiscountCap: percentText(),
  creditCheckEnabled: z.boolean(),
});
type OrderingValues = z.infer<typeof orderingSchema>;

function OrderingForm({ settings }: { settings: TenantSettings }) {
  const { t } = useTranslation();
  const money = useTenantMoney();
  const { form, versioned, canManage } = useSettingsForm<OrderingValues>({
    settings,
    schema: orderingSchema,
    toValues: (s) => ({
      manualDiscountCap: s ? money.percentToText(s.manualDiscountCapBps) : '',
      creditCheckEnabled: s?.creditCheckEnabled ?? true,
    }),
    fields: [
      {
        name: 'manualDiscountCap',
        label: t('settings.ordering.manualDiscountCap'),
        format: (value) => `${String(value)}%`,
      },
      { name: 'creditCheckEnabled', label: t('settings.ordering.creditCheck') },
    ],
    toPatch: (changed) => ({
      ...(changed.manualDiscountCap === undefined
        ? {}
        : { manualDiscountCapBps: money.percentFromText(changed.manualDiscountCap) }),
      ...(changed.creditCheckEnabled === undefined
        ? {}
        : { creditCheckEnabled: changed.creditCheckEnabled }),
    }),
  });
  return (
    <SectionPage
      title={t('settings.ordering.title')}
      description={t('settings.ordering.description')}
      canManage={canManage}
      submit={versioned.submit}
      form={form as unknown as UseFormReturn<never>}
      conflictDialog={versioned.conflictDialog}
    >
      <FormSection title={t('settings.ordering.discounts')}>
        <DecimalField
          form={form}
          name="manualDiscountCap"
          label={t('settings.ordering.manualDiscountCap')}
          hint={t('settings.ordering.manualDiscountCapHint')}
          suffix="%"
          disabled={!canManage}
        />
        <CheckboxRow
          form={form}
          name="creditCheckEnabled"
          label={t('settings.ordering.creditCheck')}
          hint={t('settings.ordering.creditCheckHint')}
          disabled={!canManage}
        />
      </FormSection>
      <Alert variant="info">{t('settings.ordering.appliesToNew')}</Alert>
    </SectionPage>
  );
}

/** DW-SET-02: ordering rules. */
export function OrderingSettingsPage() {
  return <SettingsLoader>{(settings) => <OrderingForm settings={settings} />}</SettingsLoader>;
}

const portalSchema = z.object({
  portalShowBalance: z.boolean(),
  smsOnDispatch: z.boolean(),
  returnWindowDays: integerText({ max: 365 }),
});
type PortalValues = z.infer<typeof portalSchema>;

function PortalForm({ settings }: { settings: TenantSettings }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const { form, versioned, canManage } = useSettingsForm<PortalValues>({
    settings,
    schema: portalSchema,
    toValues: (s) => ({
      portalShowBalance: s?.portalShowBalance ?? true,
      smsOnDispatch: s?.smsOnDispatch ?? false,
      returnWindowDays: String(s?.returnWindowDays ?? 7),
    }),
    fields: [
      { name: 'portalShowBalance', label: t('settings.portal.showBalance') },
      { name: 'smsOnDispatch', label: t('settings.portal.smsOnDispatch') },
      { name: 'returnWindowDays', label: t('settings.portal.returnWindowDays') },
    ],
    toPatch: (changed) => ({
      ...(changed.portalShowBalance === undefined
        ? {}
        : { portalShowBalance: changed.portalShowBalance }),
      ...(changed.smsOnDispatch === undefined ? {} : { smsOnDispatch: changed.smsOnDispatch }),
      ...(changed.returnWindowDays === undefined
        ? {}
        : { returnWindowDays: Number(changed.returnWindowDays) }),
    }),
  });
  return (
    <SectionPage
      title={t('settings.portal.title')}
      description={t('settings.portal.description')}
      canManage={canManage}
      submit={versioned.submit}
      form={form as unknown as UseFormReturn<never>}
      conflictDialog={versioned.conflictDialog}
    >
      <FormSection title={t('settings.portal.whatRetailersSee')}>
        <CheckboxRow
          form={form}
          name="portalShowBalance"
          label={t('settings.portal.showBalance')}
          hint={t('settings.portal.showBalanceHint')}
          disabled={!canManage}
        />
        <CheckboxRow
          form={form}
          name="smsOnDispatch"
          label={t('settings.portal.smsOnDispatch')}
          hint={t('settings.portal.smsOnDispatchHint')}
          disabled={!canManage}
        />
        <TextField
          form={form}
          name="returnWindowDays"
          label={t('settings.portal.returnWindowDays')}
          hint={t('settings.portal.returnWindowHint')}
          inputMode="numeric"
          dir="ltr"
          disabled={!canManage}
        />
      </FormSection>
      <FormSection title={t('settings.portal.sms')} description={t('settings.portal.smsHint')}>
        <dl className="md:col-span-2">
          <ReadOnlyValue
            label={t('settings.portal.smsDailyCap')}
            value={formatters.number(settings.smsDailyCap)}
            hint={t('settings.portal.smsDailyCapHint')}
          />
        </dl>
      </FormSection>
    </SectionPage>
  );
}

/** DW-SET-03: retailer portal settings (SMS usage and branding follow with the portal sprint). */
export function PortalSettingsPage() {
  return <SettingsLoader>{(settings) => <PortalForm settings={settings} />}</SettingsLoader>;
}
