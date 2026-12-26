import {
  invalidateApiPath,
  useDeactivateRetailerPortalUser,
  useInviteRetailerPortalUser,
  useListRetailerPortalUsers,
  type Retailer,
  type RetailerPortalUser,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  normalizePhone,
  notifySuccess,
  useErrorMessage,
  useProblemHandler,
  type DataTableColumn,
  type RowAction,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { requiredText } from '../../lib/zod';
import { UserStatusBadge } from '../users/labels';
import { ArchiveDialog } from './archive-dialog';
import { TextField } from './form-fields';
import { ServerError } from './server-error';

/** Local (01711000000) or international (+8801711000000): the server resolves the country. */
const PHONE = /^\+?\d{6,15}$/;

const inviteSchema = z.object({
  name: requiredText(),
  phone: z
    .string()
    .trim()
    .min(1, 'validation.required')
    .refine((value) => PHONE.test(normalizePhone(value)), 'retailers.portalUsers.phoneInvalid'),
});
type InviteValues = z.infer<typeof inviteSchema>;
const EMPTY: InviteValues = { name: '', phone: '' };

function InviteDialog({
  retailer,
  open,
  onOpenChange,
}: {
  retailer: Retailer;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const invite = useInviteRetailerPortalUser();
  // One key per invitation attempt: a retried submit never sends two SMS.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const form = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: EMPTY,
  });

  const close = (next: boolean) => {
    if (!next) {
      form.reset(EMPTY);
      setIdempotencyKey(crypto.randomUUID());
    }
    onOpenChange(next);
  };

  const submit = form.handleSubmit(async (values) => {
    try {
      await invite.mutateAsync({
        id: retailer.id,
        data: { name: values.name, phone: normalizePhone(values.phone) },
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      notifySuccess(t('retailers.portalUsers.invited', { name: values.name }));
      await invalidateApiPath(queryClient, `/api/v1/retailers/${retailer.id}/users`);
      close(false);
    } catch (error) {
      handleProblem(error, { setError: form.setError, fields: ['name', 'phone'] });
    }
  });

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('retailers.portalUsers.inviteTitle')}</DialogTitle>
          <DialogDescription>
            {t('retailers.portalUsers.inviteBody', { name: retailer.name })}
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={(event) => void submit(event)} className="grid gap-4">
          <ServerError form={form} />
          <TextField
            form={form}
            name="name"
            label={t('retailers.portalUsers.name')}
            maxLength={200}
            autoComplete="off"
          />
          <TextField
            form={form}
            name="phone"
            label={t('retailers.portalUsers.phone')}
            hint={t('retailers.portalUsers.phoneHint')}
            type="tel"
            inputMode="tel"
            dir="ltr"
            maxLength={20}
            placeholder="01711000000"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {t('retailers.portalUsers.send')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Portal users and open invitations of a retailer. Listing needs `retailers.read` (the screen's);
 * inviting and deactivating need `retailers.manage`. An INVITED row stands for an invitation: its
 * id is the invitation id, so there is nothing to deactivate until the person has joined.
 */
export function RetailerPortalUsers({
  retailer,
  canManage,
}: {
  retailer: Retailer;
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [deactivating, setDeactivating] = useState<RetailerPortalUser | null>(null);
  const deactivate = useDeactivateRetailerPortalUser();
  const users = useListRetailerPortalUsers(retailer.id, { query: { select: (r) => r.data.items } });

  const columns: DataTableColumn<RetailerPortalUser>[] = [
    {
      id: 'name',
      header: t('retailers.portalUsers.name'),
      primary: true,
      cell: (user) => <span className="font-medium">{user.name}</span>,
    },
    {
      id: 'phone',
      header: t('retailers.portalUsers.phone'),
      cell: (user) => (
        <span dir="ltr" className="block text-start">
          {user.phone ?? '—'}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('master.status'),
      cell: (user) => <UserStatusBadge status={user.status} />,
    },
    {
      id: 'lastLogin',
      header: t('retailers.portalUsers.lastLogin'),
      cell: (user) =>
        user.lastLoginAt ? (
          <time dateTime={user.lastLoginAt} title={formatters.dateTime(user.lastLoginAt)}>
            {formatters.relative(user.lastLoginAt)}
          </time>
        ) : (
          <span className="text-muted-foreground">{t('users.never')}</span>
        ),
    },
    {
      id: 'createdAt',
      header: t('retailers.portalUsers.added'),
      cell: (user) => formatters.date(user.createdAt),
    },
  ];

  const actions = (row: RetailerPortalUser): RowAction<RetailerPortalUser>[] => [
    {
      id: 'deactivate',
      label: t('retailers.portalUsers.deactivate'),
      destructive: true,
      // An invitation (its id is not a user id) and an already deactivated user have nothing to do.
      hidden: !canManage || row.status === 'INVITED' || row.status === 'DISABLED',
      onSelect: setDeactivating,
    },
  ];

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div className="grid gap-1.5">
          <CardTitle>{t('retailers.portalUsers.title')}</CardTitle>
          <CardDescription>{t('retailers.portalUsers.description')}</CardDescription>
        </div>
        {canManage && retailer.status !== 'ARCHIVED' ? (
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus aria-hidden="true" />
            {t('retailers.portalUsers.invite')}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="grid gap-4">
        {users.data?.some((user) => user.status === 'INVITED') ? (
          <Alert variant="info">{t('retailers.portalUsers.invitedNote')}</Alert>
        ) : null}
        <DataTable
          caption={t('retailers.portalUsers.title')}
          columns={columns}
          rows={users.data ?? []}
          getRowId={(user) => user.id}
          getRowLabel={(user) => user.name}
          isLoading={users.isPending}
          error={
            users.isError
              ? { message: describe(users.error), requestId: users.error.requestId }
              : undefined
          }
          onRetry={() => void users.refetch()}
          rowActions={actions}
          empty={
            <EmptyState
              title={t('retailers.portalUsers.empty')}
              description={canManage ? t('retailers.portalUsers.emptyBody') : undefined}
            />
          }
        />
      </CardContent>
      <InviteDialog retailer={retailer} open={inviteOpen} onOpenChange={setInviteOpen} />
      <ArchiveDialog
        open={deactivating !== null}
        onOpenChange={(open) => {
          if (!open) setDeactivating(null);
        }}
        title={t('retailers.portalUsers.deactivateTitle', { name: deactivating?.name ?? '' })}
        description={t('retailers.portalUsers.deactivateBody')}
        confirmLabel={t('retailers.portalUsers.deactivate')}
        run={() => deactivate.mutateAsync({ id: retailer.id, userId: deactivating?.id ?? '' })}
        onDone={() => {
          notifySuccess(t('retailers.portalUsers.deactivated'));
          void invalidateApiPath(queryClient, `/api/v1/retailers/${retailer.id}/users`);
        }}
      />
    </Card>
  );
}
