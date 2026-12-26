import { useListRoles, type RoleList } from '@distributor/api-client';
import { EmptyState, ErrorState, PageSkeleton, useErrorMessage } from '@distributor/ui';
import { Check, Minus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '../../layout/page-header';

/** DW-SET-07: read-only role × permission matrix from `GET /roles`. */
export function RolesPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const roles = useListRoles<RoleList>({ query: { select: (response) => response.data } });

  const header = (
    <PageHeader title={t('rolesPage.title')} description={t('rolesPage.description')} />
  );
  if (roles.isPending) {
    return (
      <>
        {header}
        <PageSkeleton />
      </>
    );
  }
  if (roles.isError) {
    return (
      <>
        {header}
        <ErrorState
          message={describe(roles.error)}
          requestId={roles.error.requestId}
          onRetry={() => void roles.refetch()}
        />
      </>
    );
  }

  const items = roles.data.items;
  const permissions = [...new Set(items.flatMap((role) => role.permissions))].sort();
  if (items.length === 0) {
    return (
      <>
        {header}
        <EmptyState title={t('rolesPage.empty')} />
      </>
    );
  }

  return (
    <>
      {header}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('rolesPage.title')}</caption>
          <thead className="bg-muted/50">
            <tr>
              <th scope="col" className="sticky start-0 bg-muted px-4 py-3 text-start font-medium">
                {t('rolesPage.permission')}
              </th>
              {items.map((role) => (
                <th key={role.code} scope="col" className="px-3 py-3 text-center font-medium">
                  {t(`roles.${role.code}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {permissions.map((permission) => (
              <tr key={permission} className="border-t">
                <th
                  scope="row"
                  className="sticky start-0 bg-background px-4 py-2 text-start font-mono text-xs font-normal"
                >
                  {permission}
                </th>
                {items.map((role) => {
                  const granted = role.permissions.includes(permission);
                  return (
                    <td key={role.code} className="px-3 py-2 text-center">
                      {granted ? (
                        <Check className="mx-auto size-4 text-success" aria-hidden="true" />
                      ) : (
                        <Minus
                          className="mx-auto size-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                      )}
                      <span className="sr-only">
                        {granted ? t('rolesPage.granted') : t('rolesPage.notGranted')}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
