import {
  getRetailer,
  ifMatch,
  invalidateApiPath,
  useArchiveRetailer,
  useBlockRetailer,
  useCreateRetailer,
  useGetRetailer,
  useGetTenantSettings,
  useListRoutesInfinite,
  useSetRetailerCredit,
  useUnblockRetailer,
  useUpdateRetailer,
  type Retailer,
  type RetailerUpdate,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  FormActions,
  FormSection,
  PageSkeleton,
  normalizePhone,
  notifySuccess,
  useErrorMessage,
  useProblemHandler,
} from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { useMe } from '../../auth/use-me';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { mergePatch, pageOptions, useAllPages } from '../../lib/pagination';
import { useTenantMoney } from '../../lib/tenant-money';
import { useVersionedForm } from '../../lib/versioned-form';
import { codeText, moneyText, requiredText } from '../../lib/zod';
import { ArchiveDialog } from './archive-dialog';
import { CheckboxRow, DecimalField, SelectField, TextField } from './form-fields';
import { usePriceListLookup, useRouteLookup } from './lookups';
import { RetailerPortalUsers } from './retailer-portal-users';
import { ServerError } from './server-error';
import { StatusBadge } from './status-badge';

const profileSchema = z.object({
  code: codeText(),
  name: requiredText(),
  ownerName: z.string().trim().max(200),
  phone: z.string().trim().max(20),
  addressLine1: z.string().trim().max(200),
  addressLine2: z.string().trim().max(200),
  city: z.string().trim().max(100),
  regionName: z.string().trim().max(100),
  postalCode: z.string().trim().max(20),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'validation.country'),
  routeId: z.string().min(1, 'validation.required'),
});
type ProfileValues = z.infer<typeof profileSchema>;

const OPTIONAL_TEXT = [
  'ownerName',
  'phone',
  'addressLine1',
  'addressLine2',
  'city',
  'regionName',
  'postalCode',
] as const;

const toProfileValues = (retailer: Retailer | undefined, country = ''): ProfileValues => ({
  code: retailer?.code ?? '',
  name: retailer?.name ?? '',
  ownerName: retailer?.ownerName ?? '',
  phone: retailer?.phone ?? '',
  addressLine1: retailer?.addressLine1 ?? '',
  addressLine2: retailer?.addressLine2 ?? '',
  city: retailer?.city ?? '',
  regionName: retailer?.regionName ?? '',
  postalCode: retailer?.postalCode ?? '',
  countryCode: retailer?.countryCode ?? country,
  routeId: retailer?.routeId ?? '',
});

/** Routes a new retailer can be created on: a sales rep only on their own routes (API design 6.6). */
const useCreatableRoutes = () => {
  const me = useMe();
  const { allowed: canReadRoutes } = usePermission('routes.read');
  const ownRoutesOnly =
    me.data?.roles.includes('SALES_REP') === true && !me.data.roles.includes('OWNER');
  const routes = useAllPages(
    useListRoutesInfinite(
      { limit: 200, ...(ownRoutesOnly ? { assigneeId: 'me' } : {}) },
      { query: { ...pageOptions, enabled: canReadRoutes === true } },
    ),
  );
  return routes;
};

function ProfileForm({
  retailer,
  canManage,
}: {
  retailer?: Retailer | undefined;
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const routes = useCreatableRoutes();
  const { allowed: canReadSettings } = usePermission('settings.read');
  const settings = useGetTenantSettings({
    query: { enabled: canReadSettings === true && !retailer, select: (r) => r.data },
  });
  const create = useCreateRetailer();
  const update = useUpdateRetailer();
  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: toProfileValues(retailer),
  });
  const loadedCountry = settings.data?.countryCode;
  useEffect(() => {
    if (!retailer && loadedCountry && !form.getValues('countryCode'))
      form.setValue('countryCode', loadedCountry);
  }, [retailer, loadedCountry, form]);

  const routeName = (id: unknown) => routes.items.find((r) => r.id === id)?.name ?? String(id);
  const versioned = useVersionedForm<ProfileValues, Retailer>({
    form,
    entity: retailer,
    toValues: (entity) => toProfileValues(entity),
    fields: [
      { name: 'code', label: t('retailers.code') },
      { name: 'name', label: t('retailers.name') },
      { name: 'ownerName', label: t('retailers.ownerName') },
      { name: 'phone', label: t('retailers.phone') },
      { name: 'addressLine1', label: t('retailers.addressLine1') },
      { name: 'addressLine2', label: t('retailers.addressLine2') },
      { name: 'city', label: t('retailers.city') },
      { name: 'regionName', label: t('retailers.regionName') },
      { name: 'postalCode', label: t('retailers.postalCode') },
      { name: 'countryCode', label: t('retailers.countryCode') },
      { name: 'routeId', label: t('retailers.route'), format: routeName },
    ],
    create: async (values) =>
      (
        await create.mutateAsync({
          data: {
            code: values.code,
            name: values.name,
            countryCode: values.countryCode,
            routeId: values.routeId,
            ...Object.fromEntries(
              OPTIONAL_TEXT.filter((f) => values[f]).map((f) => [
                f,
                f === 'phone' ? normalizePhone(values[f]) : values[f],
              ]),
            ),
          },
        })
      ).data,
    save: async (changed, version, entity) =>
      (
        await update.mutateAsync({
          id: entity.id,
          data: mergePatch<RetailerUpdate>(
            Object.fromEntries(
              Object.entries(changed).map(([key, value]) => [
                key,
                (OPTIONAL_TEXT as readonly string[]).includes(key) && value === '' ? null : value,
              ]),
            ),
          ),
          headers: { 'If-Match': ifMatch(version) },
        })
      ).data,
    reload: async (entity) => (await getRetailer(entity.id)).data,
    onSaved: (saved) => {
      void invalidateApiPath(queryClient, '/api/v1/retailers');
      if (!retailer) void navigate(`/master/retailers/${saved.id}`, { replace: true });
    },
  });

  return (
    <>
      <form noValidate onSubmit={(event) => void versioned.submit(event)} className="grid gap-6">
        <ServerError form={form} />
        <FormSection title={t('retailers.basics')}>
          <TextField
            form={form}
            name="code"
            label={t('retailers.code')}
            dir="ltr"
            maxLength={32}
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="name"
            label={t('retailers.name')}
            maxLength={200}
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="ownerName"
            label={t('retailers.ownerName')}
            maxLength={200}
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="phone"
            label={t('retailers.phone')}
            hint={canManage ? t('retailers.phoneHint') : undefined}
            type="tel"
            dir="ltr"
            maxLength={20}
            disabled={!canManage}
          />
          <SelectField
            form={form}
            name="routeId"
            label={t('retailers.route')}
            placeholder={t('retailers.chooseRoute')}
            options={routes.items
              .filter((r) => r.status === 'ACTIVE' || r.id === retailer?.routeId)
              .map((r) => ({ value: r.id, label: r.name }))}
            disabled={!canManage}
          />
        </FormSection>
        <FormSection title={t('retailers.address')}>
          <TextField
            form={form}
            name="addressLine1"
            label={t('retailers.addressLine1')}
            maxLength={200}
            className="md:col-span-2"
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="addressLine2"
            label={t('retailers.addressLine2')}
            maxLength={200}
            className="md:col-span-2"
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="city"
            label={t('retailers.city')}
            maxLength={100}
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="regionName"
            label={t('retailers.regionName')}
            maxLength={100}
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="postalCode"
            label={t('retailers.postalCode')}
            maxLength={20}
            dir="ltr"
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="countryCode"
            label={t('retailers.countryCode')}
            hint={t('retailers.countryHint')}
            maxLength={2}
            dir="ltr"
            disabled={!canManage}
          />
        </FormSection>
        {canManage ? (
          <FormActions>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {retailer ? t('common.save') : t('retailers.create')}
            </Button>
            <Button asChild variant="outline">
              <Link to="/master/retailers">{t('common.cancel')}</Link>
            </Button>
          </FormActions>
        ) : null}
      </form>
      {versioned.conflictDialog}
    </>
  );
}

const creditSchema = z
  .object({ noLimit: z.boolean(), creditLimit: z.string(), priceListId: z.string() })
  .superRefine((values, ctx) => {
    if (values.noLimit) return;
    if (values.creditLimit.trim() === '') {
      ctx.addIssue({ code: 'custom', path: ['creditLimit'], message: 'validation.required' });
    }
  });
type CreditValues = z.infer<typeof creditSchema>;

/**
 * Credit limit and price list change only through `PUT /retailers/{id}/credit` and only with
 * `retailers.credit.manage` (audited). The section does not exist for anyone else.
 */
function CreditCard({ retailer }: { retailer: Retailer }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const money = useTenantMoney();
  const priceLists = usePriceListLookup();
  const setCredit = useSetRetailerCredit();
  const toValues = (entity?: Retailer): CreditValues => ({
    noLimit: entity
      ? entity.creditLimitMinor === null || entity.creditLimitMinor === undefined
      : true,
    creditLimit: money.toText(entity?.creditLimitMinor),
    priceListId: entity?.priceListId ?? '',
  });
  const form = useForm<CreditValues>({
    resolver: zodResolver(
      creditSchema.refine(
        (v) => v.noLimit || moneyText(money.exponent).safeParse(v.creditLimit).success,
        {
          path: ['creditLimit'],
          message: 'validation.money',
        },
      ),
    ),
    defaultValues: toValues(retailer),
  });
  const noLimit = useWatch({ control: form.control, name: 'noLimit' });
  const versioned = useVersionedForm<CreditValues, Retailer>({
    form,
    entity: retailer,
    toValues,
    fields: [
      { name: 'noLimit', label: t('retailers.credit.noLimit') },
      { name: 'creditLimit', label: t('retailers.creditLimit') },
      {
        name: 'priceListId',
        label: t('retailers.priceList'),
        format: (v) =>
          priceLists.byId.get(String(v))?.name ?? t('retailers.credit.defaultPriceList'),
      },
    ],
    // PUT replaces both values: always send both, with the current form values.
    save: async (_changed, version, entity) => {
      const values = form.getValues();
      return (
        await setCredit.mutateAsync({
          id: entity.id,
          data: {
            creditLimitMinor: values.noLimit ? null : money.fromText(values.creditLimit),
            priceListId: values.priceListId === '' ? null : values.priceListId,
          },
          headers: { 'If-Match': ifMatch(version) },
        })
      ).data;
    },
    reload: async (entity) => (await getRetailer(entity.id)).data,
    onSaved: () => void invalidateApiPath(queryClient, '/api/v1/retailers'),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('retailers.credit.title')}</CardTitle>
        <CardDescription>{t('retailers.credit.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={(event) => void versioned.submit(event)} className="grid gap-4">
          <ServerError form={form} />
          <CheckboxRow
            form={form}
            name="noLimit"
            label={t('retailers.credit.noLimit')}
            hint={t('retailers.credit.noLimitHint')}
            className=""
          />
          {noLimit ? null : (
            <DecimalField
              form={form}
              name="creditLimit"
              label={t('retailers.creditLimit')}
              hint={t('retailers.credit.limitHint')}
              suffix={money.currency}
            />
          )}
          <SelectField
            form={form}
            name="priceListId"
            label={t('retailers.priceList')}
            hint={t('retailers.credit.priceListHint')}
            placeholder={t('retailers.credit.defaultPriceList')}
            options={priceLists.items
              .filter((p) => p.status === 'ACTIVE' || p.id === retailer.priceListId)
              .map((p) => ({ value: p.id, label: p.name }))}
          />
          <Button
            type="submit"
            className="justify-self-start"
            loading={form.formState.isSubmitting}
          >
            {t('retailers.credit.save')}
          </Button>
        </form>
        {versioned.conflictDialog}
      </CardContent>
    </Card>
  );
}

function StatusCard({ retailer, canManage }: { retailer: Retailer; canManage: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const block = useBlockRetailer();
  const unblock = useUnblockRetailer();
  const archive = useArchiveRetailer();
  const [confirm, setConfirm] = useState<'block' | 'archive' | null>(null);
  const refresh = () => invalidateApiPath(queryClient, '/api/v1/retailers');
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('master.status')}</CardTitle>
        {retailer.status === 'BLOCKED' ? (
          <CardDescription>{t('retailers.blockedNote')}</CardDescription>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        <StatusBadge status={retailer.status} />
        {canManage && retailer.status === 'ACTIVE' ? (
          <Button variant="outline" onClick={() => setConfirm('block')}>
            {t('retailers.block')}
          </Button>
        ) : null}
        {canManage && retailer.status === 'BLOCKED' ? (
          <Button
            variant="outline"
            onClick={() =>
              void unblock
                .mutateAsync({ id: retailer.id })
                .then(() => {
                  notifySuccess(t('retailers.unblocked'));
                  return refresh();
                })
                .catch((error: unknown) => handleProblem(error))
            }
          >
            {t('retailers.unblock')}
          </Button>
        ) : null}
        {canManage && retailer.status !== 'ARCHIVED' ? (
          <Button variant="destructive" onClick={() => setConfirm('archive')}>
            {t('common.archive')}
          </Button>
        ) : null}
      </CardContent>
      <ArchiveDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={
          confirm === 'block'
            ? t('retailers.blockTitle', { name: retailer.name })
            : t('retailers.archiveTitle', { name: retailer.name })
        }
        description={confirm === 'block' ? t('retailers.blockBody') : t('retailers.archiveBody')}
        confirmLabel={confirm === 'block' ? t('retailers.block') : t('common.archive')}
        run={() =>
          confirm === 'block'
            ? block.mutateAsync({ id: retailer.id })
            : archive.mutateAsync({ id: retailer.id })
        }
        onDone={() => {
          notifySuccess(confirm === 'block' ? t('retailers.blocked') : t('master.archived'));
          void refresh();
        }}
      />
    </Card>
  );
}

const BackLink = () => {
  const { t } = useTranslation();
  return (
    <Button asChild variant="ghost" size="sm">
      <Link to="/master/retailers">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('retailers.back')}
      </Link>
    </Button>
  );
};

/** DW-MD-08: retailer profile, credit section (permission gated) and status. */
export function RetailerDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const { allowed: canManage = false } = usePermission('retailers.manage');
  const { allowed: canManageCredit = false } = usePermission('retailers.credit.manage');
  const retailer = useGetRetailer<Retailer>(id, { query: { select: (response) => response.data } });
  // Make the route lookup available for the conflict prompt labels.
  useRouteLookup();

  if (retailer.isPending) return <PageSkeleton />;
  if (retailer.isError) {
    return (
      <div className="grid gap-4">
        <div>
          <BackLink />
        </div>
        <ErrorState
          message={describe(retailer.error)}
          requestId={retailer.error.requestId}
          onRetry={retailer.error.status === 404 ? undefined : () => void retailer.refetch()}
        />
      </div>
    );
  }
  const data = retailer.data;
  return (
    <div className="grid gap-6">
      <div>
        <BackLink />
      </div>
      <PageHeader title={data.name} description={<span dir="ltr">{data.code}</span>} />
      {canManage ? null : <Alert variant="info">{t('master.readOnly')}</Alert>}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ProfileForm key={data.id} retailer={data} canManage={canManage} />
        </div>
        <div className="grid content-start gap-6">
          <StatusCard retailer={data} canManage={canManage} />
          {canManageCredit ? <CreditCard key={data.id} retailer={data} /> : null}
        </div>
      </div>
      <RetailerPortalUsers key={data.id} retailer={data} canManage={canManage} />
    </div>
  );
}

/** DW-MD-07: new retailer (credit limit and price list are set afterwards by who may). */
export function RetailerCreatePage() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-6">
      <div>
        <BackLink />
      </div>
      <PageHeader title={t('retailers.newTitle')} description={t('retailers.newBody')} />
      <div className="max-w-3xl">
        <ProfileForm canManage />
      </div>
    </div>
  );
}
