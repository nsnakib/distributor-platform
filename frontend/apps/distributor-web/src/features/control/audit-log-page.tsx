import {
  useListAuditLogInfinite,
  type AuditEntry,
  type ListAuditLogParams,
} from '@distributor/api-client';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  FilterSelect,
  Input,
  ListToolbar,
  PageSkeleton,
  useErrorMessage,
  useListState,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { dayBoundary } from '../stock/day-boundary';
import { useUserNames } from '../stock/use-user-names';
import { JsonDiffView } from './json-diff-view';
import { TextFilter } from './text-filter';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ActorName({ entry }: { entry: AuditEntry }) {
  const { t } = useTranslation();
  if (entry.actor.type === 'SYSTEM') return <>{t('control.audit.system')}</>;
  if (entry.actor.type === 'PLATFORM_ADMIN') return <>{t('control.audit.platform')}</>;
  return <>{entry.actor.name ?? t('stock.someoneElse')}</>;
}

/** FE-7.02: the audit trail, newest first, with filters in the URL and a before/after diff per row. */
export function AuditLogPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const names = useUserNames();
  const [params, setParams] = useSearchParams();
  const state = useListState([params, setParams], {
    filters: ['entityType', 'entityId', 'actorId', 'action', 'createdFrom', 'createdTo'],
  });
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const { entityType, entityId, actorId, action, createdFrom, createdTo } = state.filters;
  const setFilter = state.setFilter;

  const entityIdInvalid = entityId !== undefined && entityId !== '' && !UUID.test(entityId);
  const from = createdFrom ? dayBoundary(createdFrom, false) : undefined;
  const to = createdTo ? dayBoundary(createdTo, true) : undefined;
  const queryParams: ListAuditLogParams = {
    limit: 50,
    ...(entityType ? { entityType } : {}),
    ...(entityId && !entityIdInvalid ? { entityId } : {}),
    ...(actorId ? { actorId } : {}),
    ...(action ? { action } : {}),
    ...(from ? { createdFrom: from } : {}),
    ...(to ? { createdTo: to } : {}),
  };
  const query = useListAuditLogInfinite(queryParams, { query: pageOptions });
  const rows = flattenPages(query.data);
  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      <PageHeader title={t('control.audit.title')} description={t('control.audit.description')} />
      <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
        <TextFilter
          label={t('control.audit.entityType')}
          value={entityType ?? ''}
          onChange={(value) => setFilter('entityType', value)}
          dir="ltr"
        />
        <div className="grid gap-1.5">
          <TextFilter
            label={t('control.audit.entityId')}
            value={entityId ?? ''}
            onChange={(value) => setFilter('entityId', value)}
            dir="ltr"
          />
          {entityIdInvalid ? (
            <p role="alert" className="text-sm text-destructive">
              {t('control.audit.entityIdInvalid')}
            </p>
          ) : null}
        </div>
        <TextFilter
          label={t('control.audit.action')}
          value={action ?? ''}
          onChange={(value) => setFilter('action', value)}
          dir="ltr"
        />
        {names.size > 0 ? (
          <FilterSelect
            label={t('control.audit.actor')}
            value={actorId ?? ''}
            onChange={(value) => setFilter('actorId', value)}
            options={[...names.entries()].map(([value, label]) => ({ value, label }))}
          />
        ) : null}
        <Field label={t('control.from')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              value={createdFrom ?? ''}
              onChange={(event) => setFilter('createdFrom', event.target.value)}
            />
          )}
        </Field>
        <Field label={t('control.to')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              value={createdTo ?? ''}
              onChange={(event) => setFilter('createdTo', event.target.value)}
            />
          )}
        </Field>
      </ListToolbar>

      {query.isPending ? <PageSkeleton /> : null}
      {query.isError ? (
        <ErrorState
          message={describe(query.error)}
          requestId={query.error.requestId}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {query.isSuccess && rows.length === 0 ? (
        <EmptyState
          title={state.hasFilters ? t('control.audit.emptyFiltered') : t('control.audit.empty')}
        />
      ) : null}
      {rows.length > 0 ? (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <caption className="sr-only">{t('control.audit.title')}</caption>
            <thead className="bg-muted/50">
              <tr>
                {(['when', 'actor', 'action', 'entity', 'changes'] as const).map((name) => (
                  <th key={name} scope="col" className="px-3 py-2 text-start font-medium">
                    {t(`control.audit.columns.${name}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((entry) => {
                const expanded = open.has(entry.id);
                const panelId = `audit-${entry.id}`;
                return (
                  <Fragment key={entry.id}>
                    <tr className="border-t align-top">
                      <td className="px-3 py-2">{formatters.dateTime(entry.createdAt)}</td>
                      <td className="px-3 py-2">
                        <ActorName entry={entry} />
                      </td>
                      <td className="px-3 py-2" dir="ltr">
                        <code className="text-xs">{entry.action}</code>
                      </td>
                      <td className="px-3 py-2" dir="ltr">
                        <div className="grid">
                          <span>{entry.entityType}</span>
                          <span className="text-xs text-muted-foreground">
                            {entry.entityId.slice(0, 8)}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-expanded={expanded}
                          aria-label={t(
                            expanded ? 'control.audit.hideFor' : 'control.audit.showFor',
                            {
                              action: entry.action,
                            },
                          )}
                          aria-controls={panelId}
                          onClick={() => toggle(entry.id)}
                        >
                          {expanded ? (
                            <ChevronDown className="rtl:rotate-90" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="rtl:rotate-180" aria-hidden="true" />
                          )}
                          {expanded ? t('control.audit.hide') : t('control.audit.show')}
                        </Button>
                      </td>
                    </tr>
                    {expanded ? (
                      <tr id={panelId} className="bg-muted/20">
                        <td colSpan={5} className="px-3 py-3">
                          <div className="grid gap-3">
                            {entry.reason ? (
                              <p className="text-sm">
                                <span className="font-medium">{t('control.audit.reason')}: </span>
                                {entry.reason}
                              </p>
                            ) : null}
                            <JsonDiffView before={entry.before} after={entry.after} />
                            {entry.requestId ? (
                              <p className="text-xs text-muted-foreground" dir="ltr">
                                {t('control.audit.requestId', { id: entry.requestId })}
                              </p>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {query.hasNextPage ? (
        <div className="mt-4 flex justify-center">
          <Button
            variant="outline"
            loading={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t('common.loadMore')}
          </Button>
        </div>
      ) : null}
    </>
  );
}
