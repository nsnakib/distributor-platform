import {
  invalidateApiPath,
  useListInvitationsInfinite,
  useResendInvitation,
  useRevokeInvitation,
  type Invitation,
  type InvitationStatus,
  type ListInvitationsParams,
} from '@distributor/api-client';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Label,
  NativeSelect,
  notifySuccess,
  PageSkeleton,
  useErrorMessage,
  useProblemHandler,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { Can } from '../../auth/permissions';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { InviteUserDialog } from './invite-user-dialog';
import { INVITATION_STATUSES } from './constants';
import { InvitationStatusBadge, RoleBadges } from './labels';

const isInvitationStatus = (value: string | null): value is InvitationStatus =>
  value !== null && (INVITATION_STATUSES as string[]).includes(value);

function InvitationActions({ invitation }: { invitation: Invitation }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const resend = useResendInvitation();
  const revoke = useRevokeInvitation();
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const refresh = () => invalidateApiPath(queryClient, '/api/v1/invitations');
  const canResend = invitation.status === 'PENDING' || invitation.status === 'EXPIRED';
  const canRevoke = invitation.status === 'PENDING';

  return (
    <div className="flex gap-2">
      {canResend ? (
        <Button
          size="sm"
          variant="outline"
          loading={resend.isPending}
          onClick={() =>
            void resend
              .mutateAsync({ id: invitation.id })
              .then(() => {
                notifySuccess(t('invitations.resent'));
                return refresh();
              })
              .catch((error: unknown) => handleProblem(error))
          }
        >
          {t('invitations.resend')}
        </Button>
      ) : null}
      {canRevoke ? (
        <Button size="sm" variant="ghost" onClick={() => setConfirmRevoke(true)}>
          {t('invitations.revoke')}
        </Button>
      ) : null}
      <ConfirmDialog
        open={confirmRevoke}
        onOpenChange={setConfirmRevoke}
        destructive
        title={t('invitations.revokeTitle')}
        description={t('invitations.revokeBody')}
        confirmLabel={t('invitations.revoke')}
        loading={revoke.isPending}
        onConfirm={() =>
          void revoke
            .mutateAsync({ id: invitation.id })
            .then(() => {
              notifySuccess(t('invitations.revoked'));
              return refresh();
            })
            .catch((error: unknown) => handleProblem(error))
            .finally(() => setConfirmRevoke(false))
        }
      />
    </div>
  );
}

/** Invitations list with status filter, load more, resend and revoke. */
export function InvitationsPage() {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const describe = useErrorMessage();
  const [params, setParams] = useSearchParams();
  const [inviteOpen, setInviteOpen] = useState(false);
  const { allowed: canManage = false } = usePermission('users.manage');
  const statusId = useId();
  const statusParam = params.get('status');
  const status = isInvitationStatus(statusParam) ? statusParam : undefined;
  const apiParams: ListInvitationsParams = { limit: 50, ...(status ? { status } : {}) };

  const invitations = useListInvitationsInfinite(apiParams, {
    query: {
      initialPageParam: undefined,
      getNextPageParam: (last) => last.data.nextCursor ?? undefined,
    },
  });
  const rows = invitations.data?.pages.flatMap((page) => page.data.items) ?? [];
  const columns = ['name', 'contact', 'loginMethod', 'roles', 'status', 'expires'] as const;

  return (
    <>
      <PageHeader
        title={t('invitations.title')}
        description={t('invitations.description')}
        actions={
          <Can permission="users.manage">
            <Button onClick={() => setInviteOpen(true)}>
              <UserPlus aria-hidden="true" />
              {t('users.invite')}
            </Button>
          </Can>
        }
      />
      <div className="mb-4 grid max-w-xs gap-1.5" role="search">
        <Label htmlFor={statusId}>{t('users.statusFilter')}</Label>
        <NativeSelect
          id={statusId}
          value={status ?? ''}
          onChange={(event) => {
            const next = new URLSearchParams(params);
            if (event.target.value) next.set('status', event.target.value);
            else next.delete('status');
            setParams(next, { replace: true });
          }}
        >
          <option value="">{t('common.all')}</option>
          {INVITATION_STATUSES.map((value) => (
            <option key={value} value={value}>
              {t(`invitationStatus.${value}`)}
            </option>
          ))}
        </NativeSelect>
      </div>

      {invitations.isPending ? (
        <PageSkeleton />
      ) : invitations.isError ? (
        <ErrorState
          message={describe(invitations.error)}
          requestId={invitations.error.requestId}
          onRetry={() => void invitations.refetch()}
        />
      ) : rows.length === 0 ? (
        <EmptyState title={t('invitations.empty')} />
      ) : (
        <div className="grid gap-4">
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <caption className="sr-only">{t('invitations.title')}</caption>
              <thead className="bg-muted/50">
                <tr>
                  {columns.map((column) => (
                    <th key={column} scope="col" className="px-4 py-3 text-start font-medium">
                      {t(`invitations.columns.${column}`)}
                    </th>
                  ))}
                  {canManage ? (
                    <th scope="col" className="px-4 py-3 text-start font-medium">
                      {t('invitations.columns.actions')}
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((invitation) => (
                  <tr key={invitation.id} className="border-t">
                    <td className="px-4 py-3 font-medium">{invitation.name ?? '—'}</td>
                    <td className="px-4 py-3" dir="ltr">
                      <span className="block text-start">
                        {invitation.email ?? invitation.phone ?? '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3">{t(`loginMethod.${invitation.loginMethod}`)}</td>
                    <td className="px-4 py-3">
                      <RoleBadges roles={invitation.roles} />
                    </td>
                    <td className="px-4 py-3">
                      <InvitationStatusBadge status={invitation.status} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <time dateTime={invitation.expiresAt}>
                        {formatters.dateTime(invitation.expiresAt)}
                      </time>
                    </td>
                    {canManage ? (
                      <td className="px-4 py-3">
                        <InvitationActions invitation={invitation} />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {invitations.hasNextPage ? (
            <Button
              variant="outline"
              className="justify-self-center"
              loading={invitations.isFetchingNextPage}
              onClick={() => void invitations.fetchNextPage()}
            >
              {t('common.loadMore')}
            </Button>
          ) : null}
        </div>
      )}
      <InviteUserDialog open={inviteOpen} onOpenChange={setInviteOpen} />
    </>
  );
}
