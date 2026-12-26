import {
  ApiError,
  ifMatch,
  invalidateApiPath,
  useDeactivateUser,
  useGetUser,
  useGetUserWarehouses,
  useReplaceUserWarehouses,
  useReactivateUser,
  useReplaceUserRoles,
  useUpdateUser,
  type StaffRole,
  type UpdateUserRequest,
  type User,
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
  ConfirmDialog,
  E164_PATTERN,
  ErrorState,
  Field,
  Input,
  NativeSelect,
  normalizePhone,
  notifySuccess,
  PageSkeleton,
  useErrorMessage,
  useFieldErrorText,
  useProblemHandler,
} from '@distributor/ui';
import { SUPPORTED_LANGUAGES, useFormatters } from '@distributor/ui/i18n';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { z } from 'zod';
import { usePermission } from '../../auth/use-permission';
import { useMe } from '../../auth/use-me';
import { PageHeader } from '../../layout/page-header';
import { useWarehouseLookup } from '../master/lookups';
import { STAFF_ROLES } from './constants';
import { UserStatusBadge } from './labels';
import { RoleCheckboxes } from './role-checkboxes';

const profileSchema = z.object({
  displayName: z.string().trim().min(1, 'validation.required').max(200),
  phone: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || E164_PATTERN.test(normalizePhone(value)),
      'validation.phone',
    ),
  language: z.enum(['', ...SUPPORTED_LANGUAGES]),
});
type ProfileValues = z.infer<typeof profileSchema>;

const toProfileValues = (user: User): ProfileValues => ({
  displayName: user.displayName,
  phone: user.phone ?? '',
  language: user.language ?? '',
});

/** 412 VERSION_CONFLICT: keep the user's edits visible and offer to reload (UX 8.5). */
function ConflictAlert({ onReload }: { onReload: () => void }) {
  const { t } = useTranslation();
  return (
    <Alert variant="warning" title={t('users.detail.conflictTitle')}>
      <p>{t('errors.codes.VERSION_CONFLICT')}</p>
      <Button size="sm" variant="outline" className="mt-2" onClick={onReload}>
        <RotateCcw aria-hidden="true" />
        {t('users.detail.reload')}
      </Button>
    </Alert>
  );
}

const isConflict = (error: unknown) => error instanceof ApiError && error.status === 412;

function ProfileCard({
  user,
  canManage,
  reload,
}: {
  user: User;
  canManage: boolean;
  reload: () => Promise<User | undefined>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const fieldError = useFieldErrorText();
  const update = useUpdateUser();
  const [conflict, setConflict] = useState(false);
  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: toProfileValues(user),
  });
  const { errors, isSubmitting, dirtyFields } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    // JSON Merge Patch: only changed fields; empty phone clears it (null).
    const patch: UpdateUserRequest = {
      ...(dirtyFields.displayName ? { displayName: values.displayName } : {}),
      ...(dirtyFields.phone ? { phone: values.phone ? normalizePhone(values.phone) : null } : {}),
      ...(dirtyFields.language && values.language ? { language: values.language } : {}),
    };
    if (Object.keys(patch).length === 0) return;
    try {
      const response = await update.mutateAsync({
        id: user.id,
        data: patch,
        headers: { 'If-Match': ifMatch(user.version) },
      });
      form.reset(toProfileValues(response.data));
      notifySuccess(t('users.detail.saved'));
      await invalidateApiPath(queryClient, '/api/v1/users');
    } catch (error) {
      if (isConflict(error)) {
        setConflict(true);
        return;
      }
      handleProblem(error, {
        setError: form.setError,
        fields: ['displayName', 'phone', 'language'],
      });
    }
  });

  const reloadLatest = async () => {
    const fresh = await reload();
    if (fresh) form.reset(toProfileValues(fresh));
    setConflict(false);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('users.detail.profile')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={submit} className="grid gap-4">
          {conflict ? <ConflictAlert onReload={() => void reloadLatest()} /> : null}
          {errors.root?.server?.message ? (
            <Alert variant="destructive">{errors.root.server.message}</Alert>
          ) : null}
          <Field label={t('users.detail.displayName')} error={fieldError(errors.displayName)}>
            {(control) => (
              <Input {...control} {...form.register('displayName')} disabled={!canManage} />
            )}
          </Field>
          <Field
            label={t('users.detail.phone')}
            hint={canManage ? t('users.detail.phoneHint') : undefined}
            error={fieldError(errors.phone)}
          >
            {(control) => (
              <Input
                {...control}
                {...form.register('phone')}
                type="tel"
                dir="ltr"
                disabled={!canManage}
              />
            )}
          </Field>
          <Field label={t('users.detail.language')} error={fieldError(errors.language)}>
            {(control) => (
              <NativeSelect {...control} {...form.register('language')} disabled={!canManage}>
                <option value="">—</option>
                {SUPPORTED_LANGUAGES.map((language) => (
                  <option key={language} value={language}>
                    {t(`languageName.${language}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          {canManage ? (
            <Button type="submit" className="justify-self-start" loading={isSubmitting}>
              {t('common.save')}
            </Button>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}

function RolesCard({
  user,
  canManage,
  isSelf,
  reload,
}: {
  user: User;
  canManage: boolean;
  isSelf: boolean;
  reload: () => Promise<User | undefined>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const describe = useErrorMessage();
  const handleProblem = useProblemHandler();
  const replace = useReplaceUserRoles();
  const initial = STAFF_ROLES.filter((role) => user.roles.includes(role));
  const [roles, setRoles] = useState<StaffRole[]>(initial);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const changed = roles.join() !== initial.join();

  const save = async () => {
    setError(null);
    if (roles.length === 0) {
      setError(t('validation.rolesMin'));
      return;
    }
    try {
      const response = await replace.mutateAsync({
        id: user.id,
        data: { roles },
        headers: { 'If-Match': ifMatch(user.version) },
      });
      setRoles(STAFF_ROLES.filter((role) => response.data.roles.includes(role)));
      notifySuccess(t('users.detail.rolesSaved'));
      await invalidateApiPath(queryClient, '/api/v1/users');
    } catch (problem) {
      if (isConflict(problem)) setConflict(true);
      else if (problem instanceof ApiError && problem.status === 422) setError(describe(problem));
      else handleProblem(problem);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('users.detail.roles')}</CardTitle>
        <CardDescription>{t('users.detail.rolesDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {conflict ? (
          <ConflictAlert
            onReload={() =>
              void reload().then((fresh) => {
                if (fresh) setRoles(STAFF_ROLES.filter((role) => fresh.roles.includes(role)));
                setConflict(false);
              })
            }
          />
        ) : null}
        {isSelf && canManage ? (
          <Alert variant="warning">{t('users.detail.selfWarning')}</Alert>
        ) : null}
        {error ? <Alert variant="destructive">{error}</Alert> : null}
        <RoleCheckboxes value={roles} onChange={setRoles} disabled={!canManage} />
        <p className="text-sm text-muted-foreground">{t('users.detail.approverHint')}</p>
        {canManage ? (
          <Button
            className="justify-self-start"
            disabled={!changed}
            loading={replace.isPending}
            onClick={() => void save()}
          >
            {t('common.save')}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** Warehouses a user works in (`GET/PUT /users/{id}/warehouses`); the picker needs `warehouses.read`. */
function WarehousesCard({ user, canManage }: { user: User; canManage: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const describe = useErrorMessage();
  const { allowed: canListWarehouses = false } = usePermission('warehouses.read');
  const warehouses = useWarehouseLookup();
  const assigned = useGetUserWarehouses(user.id, {
    query: { select: (response) => response.data.warehouseIds },
  });
  const replace = useReplaceUserWarehouses();
  const [draft, setDraft] = useState<string[] | null>(null);
  const saved = assigned.data ?? [];
  const value = draft ?? saved;
  const changed = draft !== null && [...draft].sort().join() !== [...saved].sort().join();

  const options = warehouses.items
    .filter((warehouse) => warehouse.status === 'ACTIVE' || saved.includes(warehouse.id))
    .map((warehouse) => ({
      value: warehouse.id,
      label: warehouse.name,
      hint: warehouse.status === 'ARCHIVED' ? t('status.ARCHIVED') : warehouse.code,
    }));

  const save = async () => {
    try {
      await replace.mutateAsync({ id: user.id, data: { warehouseIds: value } });
      setDraft(null);
      notifySuccess(t('users.detail.warehousesSaved'));
      await invalidateApiPath(queryClient, `/api/v1/users/${user.id}/warehouses`);
    } catch (problem) {
      handleProblem(problem);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('users.detail.warehouses')}</CardTitle>
        <CardDescription>{t('users.detail.warehousesDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {assigned.isPending ? <PageSkeleton rows={2} /> : null}
        {assigned.isError ? (
          <ErrorState message={describe(assigned.error)} onRetry={() => void assigned.refetch()} />
        ) : null}
        {assigned.isSuccess && !canListWarehouses ? (
          <p className="text-sm text-muted-foreground">
            {t('users.detail.warehousesCount', { count: saved.length })}{' '}
            {t('users.detail.warehousesNeedRead')}
          </p>
        ) : null}
        {assigned.isSuccess && canListWarehouses ? (
          warehouses.isLoading ? (
            <PageSkeleton rows={2} />
          ) : options.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('users.detail.warehousesNone')}</p>
          ) : (
            <CheckboxGroup
              legend={t('users.detail.warehouses')}
              options={options}
              value={value}
              onChange={setDraft}
              disabled={!canManage}
            />
          )
        ) : null}
        {canManage && canListWarehouses && assigned.isSuccess ? (
          <Button
            className="justify-self-start"
            disabled={!changed}
            loading={replace.isPending}
            onClick={() => void save()}
          >
            {t('common.save')}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

function StatusCard({ user, canManage }: { user: User; canManage: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const deactivate = useDeactivateUser();
  const reactivate = useReactivateUser();
  const [confirm, setConfirm] = useState<'deactivate' | 'reactivate' | null>(null);
  const disabled = user.status === 'DISABLED';

  const run = async () => {
    const action = confirm;
    if (!action) return;
    try {
      if (action === 'deactivate') await deactivate.mutateAsync({ id: user.id });
      else await reactivate.mutateAsync({ id: user.id });
      notifySuccess(
        t(action === 'deactivate' ? 'users.detail.deactivated' : 'users.detail.reactivated'),
      );
      await invalidateApiPath(queryClient, '/api/v1/users');
    } catch (error) {
      handleProblem(error);
    } finally {
      setConfirm(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('users.detail.status')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <UserStatusBadge status={user.status} />
        {canManage ? (
          disabled ? (
            <Button variant="outline" onClick={() => setConfirm('reactivate')}>
              {t('users.detail.reactivate')}
            </Button>
          ) : (
            <Button variant="destructive" onClick={() => setConfirm('deactivate')}>
              {t('users.detail.deactivate')}
            </Button>
          )
        ) : null}
      </CardContent>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        destructive={confirm === 'deactivate'}
        title={t(
          confirm === 'reactivate'
            ? 'users.detail.reactivateTitle'
            : 'users.detail.deactivateTitle',
          { name: user.displayName },
        )}
        description={t(
          confirm === 'reactivate' ? 'users.detail.reactivateBody' : 'users.detail.deactivateBody',
        )}
        confirmLabel={t(
          confirm === 'reactivate' ? 'users.detail.reactivate' : 'users.detail.deactivate',
        )}
        loading={deactivate.isPending || reactivate.isPending}
        onConfirm={() => void run()}
      />
    </Card>
  );
}

/** DW-SET-05: user detail, profile edit (If-Match), roles, deactivate/reactivate. */
export function UserDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const formatters = useFormatters();
  const describe = useErrorMessage();
  const me = useMe();
  const { allowed: canManage = false } = usePermission('users.manage');
  const user = useGetUser<User>(id, { query: { select: (response) => response.data } });

  const back = (
    <Button asChild variant="ghost" size="sm">
      <Link to="/settings/users">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('users.detail.back')}
      </Link>
    </Button>
  );

  if (user.isPending) return <PageSkeleton />;
  if (user.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <ErrorState
          message={describe(user.error)}
          requestId={user.error.requestId}
          onRetry={user.error.status === 404 ? undefined : () => void user.refetch()}
        />
      </div>
    );
  }

  const data = user.data;
  const reload = async () => (await user.refetch()).data;
  return (
    <div className="grid gap-6">
      <div>{back}</div>
      <PageHeader
        title={data.displayName}
        description={
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <span>
              {t('users.detail.loginMethod')}: {t(`loginMethod.${data.loginMethod}`)}
            </span>
            {data.email ? (
              <span dir="ltr">
                {t('users.detail.email')}: {data.email}
              </span>
            ) : null}
            <span>{t('users.detail.created', { date: formatters.date(data.createdAt) })}</span>
          </span>
        }
      />
      {!canManage ? <Alert variant="info">{t('users.detail.readOnly')}</Alert> : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <ProfileCard key={`profile-${data.id}`} user={data} canManage={canManage} reload={reload} />
        <div className="grid content-start gap-6">
          <RolesCard
            key={`roles-${data.id}-${data.version}`}
            user={data}
            canManage={canManage}
            isSelf={me.data?.id === data.id}
            reload={reload}
          />
          <WarehousesCard key={`warehouses-${data.id}`} user={data} canManage={canManage} />
          <StatusCard user={data} canManage={canManage} />
        </div>
      </div>
    </div>
  );
}
