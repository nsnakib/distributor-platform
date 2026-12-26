import {
  getRoute,
  ifMatch,
  invalidateApiPath,
  useArchiveRoute,
  useCreateRoute,
  useGetRoute,
  useListRetailersInfinite,
  useListRouteAssignments,
  useListUsersInfinite,
  useReplaceRouteAssignments,
  useRestoreRoute,
  useUpdateRoute,
  type Route,
  type RouteUpdate,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CheckboxGroup,
  ErrorState,
  FormActions,
  FormSection,
  PageSkeleton,
  notifySuccess,
  useErrorMessage,
  useProblemHandler,
} from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { mergePatch, pageOptions, useAllPages } from '../../lib/pagination';
import { useVersionedForm } from '../../lib/versioned-form';
import { codeText, requiredText } from '../../lib/zod';
import { ArchiveDialog } from './archive-dialog';
import { SelectField, TextField } from './form-fields';
import { useWarehouseLookup } from './lookups';
import { ServerError } from './server-error';
import { StatusBadge } from './status-badge';
import { useWeekdays } from './weekdays';

const schema = z.object({
  code: codeText(),
  name: requiredText(),
  warehouseId: z.string().min(1, 'validation.required'),
  visitWeekdays: z.array(z.string()),
});
type Values = z.infer<typeof schema>;

const toValues = (route?: Route): Values => ({
  code: route?.code ?? '',
  name: route?.name ?? '',
  warehouseId: route?.warehouseId ?? '',
  visitWeekdays: [...(route?.visitWeekdays ?? [])].sort((a, b) => a - b).map(String),
});

function RouteForm({ route, canManage }: { route?: Route | undefined; canManage: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const weekdays = useWeekdays();
  const warehouses = useWarehouseLookup();
  const create = useCreateRoute();
  const update = useUpdateRoute();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(route) });
  const days = (values: string[]) => values.map(Number);
  const versioned = useVersionedForm<Values, Route>({
    form,
    entity: route,
    toValues,
    fields: [
      { name: 'code', label: t('routes.code') },
      { name: 'name', label: t('routes.name') },
      {
        name: 'warehouseId',
        label: t('routes.warehouse'),
        format: (v) => warehouses.byId.get(String(v))?.name ?? String(v),
      },
      {
        name: 'visitWeekdays',
        label: t('routes.visitDays'),
        format: (v) =>
          weekdays
            .filter((d) => Array.isArray(v) && v.includes(d.value))
            .map((d) => d.short)
            .join(', ') || '—',
      },
    ],
    create: async (values) =>
      (
        await create.mutateAsync({
          data: {
            code: values.code,
            name: values.name,
            warehouseId: values.warehouseId,
            visitWeekdays: days(values.visitWeekdays),
          },
        })
      ).data,
    save: async (changed, version, entity) =>
      (
        await update.mutateAsync({
          id: entity.id,
          data: mergePatch<RouteUpdate>({
            ...changed,
            ...(changed.visitWeekdays ? { visitWeekdays: days(changed.visitWeekdays) } : {}),
          }),
          headers: { 'If-Match': ifMatch(version) },
        })
      ).data,
    reload: async (entity) => (await getRoute(entity.id)).data,
    onSaved: (saved) => {
      void invalidateApiPath(queryClient, '/api/v1/routes');
      if (!route) void navigate(`/master/routes/${saved.id}`, { replace: true });
    },
  });

  return (
    <>
      <form noValidate onSubmit={(event) => void versioned.submit(event)} className="grid gap-6">
        <ServerError form={form} />
        <FormSection title={t('routes.basics')}>
          <TextField
            form={form}
            name="code"
            label={t('routes.code')}
            dir="ltr"
            maxLength={32}
            disabled={!canManage}
          />
          <TextField
            form={form}
            name="name"
            label={t('routes.name')}
            maxLength={200}
            disabled={!canManage}
          />
          <SelectField
            form={form}
            name="warehouseId"
            label={t('routes.warehouse')}
            placeholder={t('routes.chooseWarehouse')}
            options={warehouses.items
              .filter((w) => w.status === 'ACTIVE' || w.id === route?.warehouseId)
              .map((w) => ({ value: w.id, label: w.name }))}
            disabled={!canManage}
          />
          <Controller
            control={form.control}
            name="visitWeekdays"
            render={({ field }) => (
              <CheckboxGroup
                legend={t('routes.visitDays')}
                layout="inline"
                options={weekdays.map((day) => ({ value: day.value, label: day.long }))}
                value={field.value}
                onChange={field.onChange}
                disabled={!canManage}
                className="md:col-span-2"
              />
            )}
          />
        </FormSection>
        {canManage ? (
          <FormActions>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {route ? t('common.save') : t('routes.create')}
            </Button>
            <Button asChild variant="outline">
              <Link to="/master/routes">{t('common.cancel')}</Link>
            </Button>
          </FormActions>
        ) : null}
      </form>
      {versioned.conflictDialog}
    </>
  );
}

/** Sales reps on the route (D5). Replacing the set needs `routes.manage`; choosing reps needs `users.read`. */
function AssignmentsCard({ route, canManage }: { route: Route; canManage: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const describe = useErrorMessage();
  const { allowed: canListUsers = false } = usePermission('users.read');
  const assignments = useListRouteAssignments(route.id, { query: { select: (r) => r.data.items } });
  const reps = useAllPages(
    useListUsersInfinite(
      { role: 'SALES_REP', status: ['ACTIVE'], limit: 200 },
      { query: { ...pageOptions, enabled: canManage && canListUsers } },
    ),
  );
  const replace = useReplaceRouteAssignments();
  const [draft, setDraft] = useState<string[] | null>(null);

  if (assignments.isPending) return <PageSkeleton rows={2} />;
  if (assignments.isError) {
    return (
      <ErrorState
        message={describe(assignments.error)}
        requestId={assignments.error.requestId}
        onRetry={() => void assignments.refetch()}
      />
    );
  }
  const assigned = assignments.data.map((a) => a.userId);
  const selected = draft ?? assigned;
  const editable = canManage && canListUsers;
  // Reps no longer selectable (deactivated) stay listed so that saving does not drop them silently.
  const options = [
    ...reps.items.map((u) => ({ value: u.id, label: u.displayName })),
    ...assignments.data
      .filter((a) => !reps.items.some((u) => u.id === a.userId))
      .map((a) => ({ value: a.userId, label: a.displayName })),
  ];

  const save = async () => {
    try {
      await replace.mutateAsync({ id: route.id, data: { userIds: selected } });
      notifySuccess(t('routes.assignments.saved'));
      setDraft(null);
      await invalidateApiPath(queryClient, `/api/v1/routes/${route.id}/assignments`);
    } catch (error) {
      handleProblem(error);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('routes.assignments.title')}</CardTitle>
        <CardDescription>{t('routes.assignments.description')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {editable ? (
          <>
            {reps.isLoading ? (
              <PageSkeleton rows={2} />
            ) : options.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('routes.assignments.noReps')}</p>
            ) : (
              <CheckboxGroup
                legend={t('routes.assignments.reps')}
                options={options}
                value={selected}
                onChange={setDraft}
              />
            )}
            <Button
              className="justify-self-start"
              disabled={draft === null}
              loading={replace.isPending}
              onClick={() => void save()}
            >
              {t('common.save')}
            </Button>
          </>
        ) : assignments.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('routes.assignments.none')}</p>
        ) : (
          <ul className="grid gap-1 text-sm">
            {assignments.data.map((a) => (
              <li key={a.userId}>{a.displayName}</li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function RouteRetailersCard({ route }: { route: Route }) {
  const { t } = useTranslation();
  const { allowed: canRead = false } = usePermission('retailers.read');
  const retailers = useListRetailersInfinite(
    { routeId: route.id, limit: 20, sort: 'name' },
    { query: { ...pageOptions, enabled: canRead } },
  );
  if (!canRead) return null;
  const rows = retailers.data?.pages.flatMap((page) => page.data.items) ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('routes.retailers.title')}</CardTitle>
        <CardDescription>{t('routes.retailers.description')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {retailers.isPending ? (
          <PageSkeleton rows={2} />
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('routes.retailers.none')}</p>
        ) : (
          <ul className="grid gap-1 text-sm">
            {rows.map((retailer) => (
              <li key={retailer.id}>
                <Link
                  to={`/master/retailers/${retailer.id}`}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {retailer.name}
                </Link>{' '}
                <span className="text-muted-foreground" dir="ltr">
                  {retailer.code}
                </span>
              </li>
            ))}
          </ul>
        )}
        {retailers.hasNextPage ? (
          <Button
            variant="outline"
            className="justify-self-start"
            loading={retailers.isFetchingNextPage}
            onClick={() => void retailers.fetchNextPage()}
          >
            {t('common.loadMore')}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

function StatusCard({ route, canManage }: { route: Route; canManage: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const archive = useArchiveRoute();
  const restore = useRestoreRoute();
  const [confirm, setConfirm] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('master.status')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <StatusBadge status={route.status} />
        {canManage ? (
          route.status === 'ARCHIVED' ? (
            <Button
              variant="outline"
              onClick={() =>
                void restore
                  .mutateAsync({ id: route.id })
                  .then(() => {
                    notifySuccess(t('master.restored'));
                    return invalidateApiPath(queryClient, '/api/v1/routes');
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
        title={t('routes.archiveTitle', { name: route.name })}
        description={t('routes.archiveBody')}
        confirmLabel={t('common.archive')}
        run={() => archive.mutateAsync({ id: route.id })}
        onDone={() => {
          notifySuccess(t('master.archived'));
          void invalidateApiPath(queryClient, '/api/v1/routes');
        }}
      />
    </Card>
  );
}

const BackLink = () => {
  const { t } = useTranslation();
  return (
    <Button asChild variant="ghost" size="sm">
      <Link to="/master/routes">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('routes.back')}
      </Link>
    </Button>
  );
};

/** DW-MD-06: route detail with sales rep assignment and the retailers on the route. */
export function RouteDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const { allowed: canManage = false } = usePermission('routes.manage');
  const route = useGetRoute<Route>(id, { query: { select: (response) => response.data } });
  if (route.isPending) return <PageSkeleton />;
  if (route.isError) {
    return (
      <div className="grid gap-4">
        <div>
          <BackLink />
        </div>
        <ErrorState
          message={describe(route.error)}
          requestId={route.error.requestId}
          onRetry={route.error.status === 404 ? undefined : () => void route.refetch()}
        />
      </div>
    );
  }
  const data = route.data;
  return (
    <div className="grid gap-6">
      <div>
        <BackLink />
      </div>
      <PageHeader title={data.name} description={<span dir="ltr">{data.code}</span>} />
      {canManage ? null : <Alert variant="info">{t('master.readOnly')}</Alert>}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <RouteForm key={data.id} route={data} canManage={canManage} />
        </div>
        <div className="grid content-start gap-6">
          <StatusCard route={data} canManage={canManage} />
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <AssignmentsCard route={data} canManage={canManage} />
        <RouteRetailersCard route={data} />
      </div>
    </div>
  );
}

/** DW-MD-05: new route. */
export function RouteCreatePage() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-6">
      <div>
        <BackLink />
      </div>
      <PageHeader title={t('routes.newTitle')} description={t('routes.newBody')} />
      <div className="max-w-3xl">
        <RouteForm canManage />
      </div>
    </div>
  );
}
