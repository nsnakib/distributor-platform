import {
  StaffRole,
  useListUsersInfinite,
  type StaffRole as StaffRoleType,
  type User,
  type UserStatus as UserStatusType,
} from '@distributor/api-client';
import {
  Button,
  DataTable,
  EmptyState,
  FilterSelect,
  ListToolbar,
  useErrorMessage,
  useListState,
  type DataTableColumn,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { Can } from '../../auth/permissions';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { USER_STATUSES } from './constants';
import { InviteUserDialog } from './invite-user-dialog';
import { RoleBadges, UserStatusBadge } from './labels';

const PAGE_SIZE = 50;
const ROLES = Object.values(StaffRole);

const asStatus = (value: string): UserStatusType | undefined =>
  USER_STATUSES.find((status) => status === value);
const asRole = (value: string): StaffRoleType | undefined => ROLES.find((role) => role === value);

/** DW-SET-04: staff list with filters in the URL and cursor pagination ("load more"). */
export function UsersPage() {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const describe = useErrorMessage();
  const state = useListState(useSearchParams(), { filters: ['status', 'role'] });
  const [inviteOpen, setInviteOpen] = useState(false);

  // `status` is an array in the contract (`status=ACTIVE,INVITED`); the screen filters by one.
  const status = asStatus(state.filters.status ?? '');
  const role = asRole(state.filters.role ?? '');
  const users = useListUsersInfinite(
    {
      limit: PAGE_SIZE,
      ...(status ? { status: [status] } : {}),
      ...(role ? { role } : {}),
      ...(state.q ? { q: state.q } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(users.data);

  const columns: DataTableColumn<User>[] = [
    {
      id: 'name',
      header: t('users.columns.name'),
      primary: true,
      cell: (user) => (
        <Link
          to={`/settings/users/${user.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {user.displayName}
        </Link>
      ),
    },
    {
      id: 'loginMethod',
      header: t('users.columns.loginMethod'),
      cell: (user) => t(`loginMethod.${user.loginMethod}`),
    },
    {
      id: 'contact',
      header: t('users.columns.contact'),
      cell: (user) => (
        <span dir="ltr" className="block text-start">
          {user.email ?? user.phone ?? '—'}
        </span>
      ),
    },
    {
      id: 'roles',
      header: t('users.columns.roles'),
      cell: (user) => <RoleBadges roles={user.roles} />,
    },
    {
      id: 'status',
      header: t('users.columns.status'),
      cell: (user) => <UserStatusBadge status={user.status} />,
    },
    {
      id: 'lastLogin',
      header: t('users.columns.lastLogin'),
      cell: (user) =>
        user.lastLoginAt ? (
          <time dateTime={user.lastLoginAt} title={formatters.dateTime(user.lastLoginAt)}>
            {formatters.relative(user.lastLoginAt)}
          </time>
        ) : (
          <span className="text-muted-foreground">{t('users.never')}</span>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('users.title')}
        description={t('users.description')}
        actions={
          <Can permission="users.manage">
            <Button onClick={() => setInviteOpen(true)}>
              <UserPlus aria-hidden="true" />
              {t('users.invite')}
            </Button>
          </Can>
        }
      />
      <ListToolbar
        searchLabel={t('users.searchLabel')}
        q={state.q}
        onSearch={state.setSearch}
        hasFilters={state.hasFilters}
        onClear={state.clear}
      >
        <FilterSelect
          label={t('users.statusFilter')}
          value={state.filters.status ?? ''}
          onChange={(value) => state.setFilter('status', value)}
          options={USER_STATUSES.map((value) => ({ value, label: t(`userStatus.${value}`) }))}
        />
        <FilterSelect
          label={t('users.roleFilter')}
          value={state.filters.role ?? ''}
          onChange={(value) => state.setFilter('role', value)}
          options={ROLES.map((value) => ({ value, label: t(`roles.${value}`) }))}
        />
      </ListToolbar>
      <DataTable
        caption={t('users.title')}
        columns={columns}
        rows={rows}
        getRowId={(user) => user.id}
        getRowLabel={(user) => user.displayName}
        isLoading={users.isPending}
        error={
          users.isError
            ? { message: describe(users.error), requestId: users.error.requestId }
            : undefined
        }
        onRetry={() => void users.refetch()}
        hasNextPage={users.hasNextPage}
        isFetchingNextPage={users.isFetchingNextPage}
        onLoadMore={() => void users.fetchNextPage()}
        isRefreshing={users.isFetching && !users.isFetchingNextPage && !users.isPending}
        empty={
          <EmptyState title={state.hasFilters ? t('users.empty') : t('users.emptyNoFilters')} />
        }
      />
      <InviteUserDialog open={inviteOpen} onOpenChange={setInviteOpen} />
    </>
  );
}
