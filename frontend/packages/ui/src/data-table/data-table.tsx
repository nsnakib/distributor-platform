import { ArrowDown, ArrowUp, ArrowUpDown, MoreHorizontal } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/dropdown-menu';
import { Skeleton } from '../components/skeleton';
import { EmptyState, ErrorState } from '../components/states';
import { cn } from '../lib/cn';
import { nextSort, sortDirection } from './list-state';
import { useIsWide } from './use-media-query';

export interface DataTableColumn<Row> {
  id: string;
  header: string;
  cell: (row: Row) => ReactNode;
  /** API sort field (`sort=name`); makes the header a sort button. */
  sortField?: string;
  /** Title line of the card on phones. Exactly one column should be primary. */
  primary?: boolean;
  /** Left out of the phone cards. */
  hideOnCard?: boolean;
  className?: string;
}

export interface RowAction<Row> {
  id: string;
  label: string;
  onSelect: (row: Row) => void;
  destructive?: boolean;
  /** Not rendered at all (no permission, wrong state). */
  hidden?: boolean;
  disabled?: boolean;
}

export interface DataTableProps<Row> {
  /** Accessible name of the table (visually hidden caption). */
  caption: string;
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  getRowId: (row: Row) => string;
  /** Name of a row for the actions button label ("Actions for Mango Juice"). */
  getRowLabel: (row: Row) => string;
  isLoading?: boolean;
  /** Error message; shows the error state with Retry. */
  error?: { message: string; requestId?: string | undefined } | undefined;
  onRetry?: () => void;
  /** Current sort (`-name` = descending) and its setter; omit for an unsortable table. */
  sort?: string | undefined;
  onSortChange?: (sort: string | undefined) => void;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  onLoadMore?: () => void;
  rowActions?: (row: Row) => readonly RowAction<Row>[];
  /** Shown when there are no rows (filtered or not); default is a generic empty state. */
  empty?: ReactNode;
  /** Dim rows while a refetch with new filters is in flight. */
  isRefreshing?: boolean;
  /** `auto` follows the screen width (table from tablet up, cards on phones). */
  layout?: 'auto' | 'table' | 'cards';
  className?: string;
}

function RowMenu<Row>({
  row,
  actions,
  label,
}: {
  row: Row;
  actions: readonly RowAction<Row>[];
  label: string;
}) {
  const { t } = useTranslation();
  const visible = actions.filter((action) => !action.hidden);
  if (visible.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('table.rowActions', { name: label })}>
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {visible.map((action) => (
          <DropdownMenuItem
            key={action.id}
            disabled={action.disabled === true}
            className={action.destructive ? 'text-destructive focus:text-destructive' : undefined}
            onSelect={() => action.onSelect(row)}
          >
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SortHeader({
  column,
  sort,
  onSortChange,
}: {
  column: DataTableColumn<never>;
  sort: string | undefined;
  onSortChange: (sort: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const field = column.sortField ?? '';
  const direction = sortDirection(sort, field);
  const Icon =
    direction === 'ascending' ? ArrowUp : direction === 'descending' ? ArrowDown : ArrowUpDown;
  return (
    <button
      type="button"
      className="inline-flex min-h-8 items-center gap-1 rounded-sm font-medium hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      onClick={() => onSortChange(nextSort(sort, field))}
    >
      {column.header}
      <Icon className="size-3.5" aria-hidden="true" />
      <span className="sr-only">{t('table.sortBy', { column: column.header })}</span>
    </button>
  );
}

/**
 * FE-2.02 DataTable: server (cursor) pagination with "Load more", sortable headers, row actions,
 * loading, empty and error states, and a card list on phones. It is controlled: search, filters
 * and sort come from `useListState` (URL) and the rows from an infinite query.
 */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  getRowId,
  getRowLabel,
  isLoading = false,
  error,
  onRetry,
  sort,
  onSortChange,
  hasNextPage = false,
  isFetchingNextPage = false,
  onLoadMore,
  rowActions,
  empty,
  isRefreshing = false,
  layout = 'auto',
  className,
}: DataTableProps<Row>) {
  const { t } = useTranslation();
  const screenIsWide = useIsWide();
  const wide = layout === 'auto' ? screenIsWide : layout === 'table';

  if (isLoading) {
    return (
      <div role="status" aria-live="polite" className={cn('grid gap-2', className)}>
        <span className="sr-only">{t('common.loading')}</span>
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-12 w-full" />
        ))}
      </div>
    );
  }
  if (error) {
    return (
      <ErrorState
        message={error.message}
        requestId={error.requestId}
        {...(onRetry ? { onRetry } : {})}
        className={className}
      />
    );
  }
  if (rows.length === 0) {
    return <>{empty ?? <EmptyState title={t('table.empty')} className={className} />}</>;
  }

  const primary = columns.find((column) => column.primary) ?? columns[0];
  const sortable = onSortChange !== undefined;

  return (
    <div className={cn('grid gap-4', className)} aria-busy={isRefreshing || undefined}>
      {wide ? (
        <div
          className={cn(
            'overflow-x-auto rounded-lg border transition-opacity',
            isRefreshing && 'opacity-60',
          )}
        >
          <table className="w-full text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead className="bg-muted/50">
              <tr>
                {columns.map((column) => (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={
                      sortable && column.sortField
                        ? sortDirection(sort, column.sortField)
                        : undefined
                    }
                    className={cn('px-4 py-3 text-start font-medium', column.className)}
                  >
                    {sortable && column.sortField ? (
                      <SortHeader
                        column={column as DataTableColumn<never>}
                        sort={sort}
                        onSortChange={onSortChange}
                      />
                    ) : (
                      column.header
                    )}
                  </th>
                ))}
                {rowActions ? (
                  <th scope="col" className="w-12 px-2 py-3">
                    <span className="sr-only">{t('table.actions')}</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={getRowId(row)} className="border-t hover:bg-muted/30">
                  {columns.map((column) => (
                    <td key={column.id} className={cn('px-4 py-3', column.className)}>
                      {column.cell(row)}
                    </td>
                  ))}
                  {rowActions ? (
                    <td className="px-2 py-1 text-end">
                      <RowMenu row={row} actions={rowActions(row)} label={getRowLabel(row)} />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul aria-label={caption} className={cn('grid gap-3', isRefreshing && 'opacity-60')}>
          {rows.map((row) => (
            <li key={getRowId(row)} className="grid gap-2 rounded-lg border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 font-medium">{primary ? primary.cell(row) : null}</div>
                {rowActions ? (
                  <RowMenu row={row} actions={rowActions(row)} label={getRowLabel(row)} />
                ) : null}
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                {columns
                  .filter((column) => column !== primary && !column.hideOnCard)
                  .map((column) => (
                    <div key={column.id} className="contents">
                      <dt className="text-muted-foreground">{column.header}</dt>
                      <dd className="min-w-0">{column.cell(row)}</dd>
                    </div>
                  ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col items-center gap-2">
        <p className="text-sm text-muted-foreground" role="status">
          {t('table.showing', { count: rows.length })}
        </p>
        {hasNextPage && onLoadMore ? (
          <Button variant="outline" loading={isFetchingNextPage} onClick={onLoadMore}>
            {t('common.loadMore')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
