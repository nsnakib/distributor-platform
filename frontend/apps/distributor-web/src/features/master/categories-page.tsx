import {
  ifMatch,
  invalidateApiPath,
  getCategory,
  useArchiveCategory,
  useCreateCategory,
  useListCategoriesInfinite,
  useRestoreCategory,
  useUpdateCategory,
  type Category,
  type CategoryUpdate,
} from '@distributor/api-client';
import {
  Button,
  DataTable,
  FormSheet,
  ListToolbar,
  notifySuccess,
  useErrorMessage,
  useListState,
  useProblemHandler,
  type DataTableColumn,
  type RowAction,
} from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { Can } from '../../auth/permissions';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { codeText, integerText, requiredText } from '../../lib/zod';
import { mergePatch, pageOptions, useAllPages } from '../../lib/pagination';
import { useVersionedForm } from '../../lib/versioned-form';
import { ArchiveDialog } from './archive-dialog';
import { ArchivedFilter } from './archived-filter';
import { ServerError } from './server-error';
import { SelectField, TextField } from './form-fields';
import { useCategoryLookup } from './lookups';
import { StatusBadge } from './status-badge';

const schema = z.object({
  code: codeText(),
  name: requiredText(),
  parentId: z.string(),
  sortOrder: integerText({ required: false, max: 100_000 }),
});
type Values = z.infer<typeof schema>;

const toValues = (category?: Category): Values => ({
  code: category?.code ?? '',
  name: category?.name ?? '',
  parentId: category?.parentId ?? '',
  sortOrder: category?.sortOrder === undefined ? '' : String(category.sortOrder),
});

interface SheetTarget {
  category?: Category;
  /** Pre-selected parent when adding a subcategory. */
  parentId?: string;
}

function CategorySheet({
  target,
  topLevel,
  onClose,
}: {
  target: SheetTarget;
  topLevel: Category[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const { category } = target;
  // Whole tree (not the searched list): moving needs every category, including archived children.
  const lookup = useCategoryLookup();
  const hasChildren =
    category !== undefined && lookup.items.some((candidate) => candidate.parentId === category.id);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { ...toValues(category), parentId: category?.parentId ?? target.parentId ?? '' },
  });
  const parentId = category?.parentId ?? target.parentId ?? '';
  /** Server rule: a top-level category other than itself; a category with children stays top level. */
  const validParents = hasChildren
    ? []
    : lookup.items.filter((candidate) => !candidate.parentId && candidate.id !== category?.id);
  const done = () => {
    void invalidateApiPath(queryClient, '/api/v1/categories');
    onClose();
  };

  const versioned = useVersionedForm<Values, Category>({
    form,
    entity: category,
    toValues,
    fields: [
      { name: 'code', label: t('categories.code') },
      { name: 'name', label: t('categories.name') },
      {
        name: 'parentId',
        label: t('categories.parent'),
        format: (value) =>
          typeof value === 'string' && value !== ''
            ? (lookup.byId.get(value)?.name ?? value)
            : t('categories.topLevel'),
      },
      { name: 'sortOrder', label: t('categories.sortOrder') },
    ],
    create: async (values) =>
      (
        await create.mutateAsync({
          data: {
            code: values.code,
            name: values.name,
            ...(values.parentId ? { parentId: values.parentId } : {}),
            ...(values.sortOrder ? { sortOrder: Number(values.sortOrder) } : {}),
          },
        })
      ).data,
    save: async (changed, version, entity) =>
      (
        await update.mutateAsync({
          id: entity.id,
          data: mergePatch<CategoryUpdate>({
            ...(changed.code === undefined ? {} : { code: changed.code }),
            ...(changed.name === undefined ? {} : { name: changed.name }),
            // A new parent, or null to make the category top level.
            ...(changed.parentId === undefined ? {} : { parentId: changed.parentId || null }),
            ...(changed.sortOrder === undefined || changed.sortOrder === ''
              ? {}
              : { sortOrder: Number(changed.sortOrder) }),
          }),
          headers: { 'If-Match': ifMatch(version) },
        })
      ).data,
    reload: async (entity) => (await getCategory(entity.id)).data,
    onSaved: done,
  });

  return (
    <>
      <FormSheet
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={category ? t('categories.editTitle') : t('categories.newTitle')}
        description={t('categories.depthHint')}
        formId="category-form"
        submitLabel={t('common.save')}
        loading={form.formState.isSubmitting}
      >
        <form
          id="category-form"
          noValidate
          onSubmit={(event) => void versioned.submit(event)}
          className="grid gap-4"
        >
          <ServerError form={form} />
          <TextField
            form={form}
            name="code"
            label={t('categories.code')}
            dir="ltr"
            maxLength={32}
          />
          <TextField form={form} name="name" label={t('categories.name')} maxLength={200} />
          <SelectField
            // Re-applies the saved parent once the options (the whole tree) have loaded.
            key={lookup.isLoading ? 'loading' : 'ready'}
            form={form}
            name="parentId"
            label={t('categories.parent')}
            hint={
              category
                ? hasChildren
                  ? t('categories.parentHasChildren')
                  : t('categories.parentMoveHint')
                : t('categories.parentHint')
            }
            placeholder={t('categories.topLevel')}
            options={(category ? validParents : topLevel)
              .filter((candidate) => candidate.status === 'ACTIVE' || candidate.id === parentId)
              .map((candidate) => ({ value: candidate.id, label: candidate.name }))}
            disabled={hasChildren}
          />
          <TextField
            form={form}
            name="sortOrder"
            label={t('categories.sortOrder')}
            hint={t('categories.sortOrderHint')}
            inputMode="numeric"
            dir="ltr"
          />
        </form>
      </FormSheet>
      {versioned.conflictDialog}
    </>
  );
}

interface Row {
  category: Category;
  depth: 0 | 1;
}

/** Two-level tree (D7): each top-level category followed by its children. */
const toTreeRows = (items: Category[]): Row[] => {
  const children = new Map<string, Category[]>();
  for (const item of items) {
    if (item.parentId) children.set(item.parentId, [...(children.get(item.parentId) ?? []), item]);
  }
  const rows: Row[] = [];
  const top = items.filter((item) => !item.parentId);
  const topIds = new Set(top.map((item) => item.id));
  for (const item of top) {
    rows.push({ category: item, depth: 0 });
    for (const child of children.get(item.id) ?? []) rows.push({ category: child, depth: 1 });
  }
  // Children whose parent is not loaded (search results) are still shown.
  for (const item of items) {
    if (item.parentId && !topIds.has(item.parentId)) rows.push({ category: item, depth: 1 });
  }
  return rows;
};

/** DW-MD-02: categories as a two-level tree. */
export function CategoriesPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const state = useListState(useSearchParams(), { filters: ['includeArchived'] });
  const { allowed: canManage = false } = usePermission('catalogue.manage');
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const [archiving, setArchiving] = useState<Category | null>(null);
  const archive = useArchiveCategory();
  const restore = useRestoreCategory();
  const handleProblem = useProblemHandler();

  const query = useListCategoriesInfinite(
    {
      limit: 200,
      sort: 'sortOrder,name',
      ...(state.q ? { q: state.q } : {}),
      ...(state.filters.includeArchived === 'true' ? { includeArchived: true } : {}),
    },
    { query: pageOptions },
  );
  const all = useAllPages(query);
  const rows = useMemo(
    () =>
      state.q
        ? all.items.map((category): Row => ({ category, depth: category.parentId ? 1 : 0 }))
        : toTreeRows(all.items),
    [all.items, state.q],
  );
  const topLevel = all.items.filter((item) => !item.parentId);

  const columns: DataTableColumn<Row>[] = [
    {
      id: 'name',
      header: t('categories.name'),
      primary: true,
      cell: ({ category, depth }) => (
        <span className={depth === 1 ? 'ps-6' : 'font-medium'}>
          {depth === 1 ? <span aria-hidden="true">↳ </span> : null}
          {category.name}
        </span>
      ),
    },
    {
      id: 'code',
      header: t('categories.code'),
      cell: ({ category }) => <span dir="ltr">{category.code}</span>,
    },
    {
      id: 'level',
      header: t('categories.level'),
      cell: ({ category }) => t('categories.levelValue', { level: category.level }),
    },
    {
      id: 'status',
      header: t('master.status'),
      cell: ({ category }) => <StatusBadge status={category.status} />,
    },
  ];

  const actions = (row: Row): RowAction<Row>[] => [
    {
      id: 'edit',
      label: t('common.edit'),
      hidden: !canManage,
      onSelect: ({ category }) => setSheet({ category }),
    },
    {
      id: 'addChild',
      label: t('categories.addSub'),
      hidden: !canManage || row.category.level !== 1 || row.category.status !== 'ACTIVE',
      onSelect: ({ category }) => setSheet({ parentId: category.id }),
    },
    {
      id: 'archive',
      label: t('common.archive'),
      destructive: true,
      hidden: !canManage || row.category.status === 'ARCHIVED',
      onSelect: ({ category }) => setArchiving(category),
    },
    {
      id: 'restore',
      label: t('common.restore'),
      hidden: !canManage || row.category.status !== 'ARCHIVED',
      onSelect: ({ category }) => {
        void restore
          .mutateAsync({ id: category.id })
          .then(() => {
            notifySuccess(t('master.restored'));
            return invalidateApiPath(queryClient, '/api/v1/categories');
          })
          .catch((error: unknown) => handleProblem(error));
      },
    },
  ];

  return (
    <>
      <PageHeader
        title={t('categories.title')}
        description={t('categories.description')}
        actions={
          <Can permission="catalogue.manage">
            <Button onClick={() => setSheet({})}>
              <Plus aria-hidden="true" />
              {t('categories.new')}
            </Button>
          </Can>
        }
      />
      <ListToolbar
        searchLabel={t('categories.search')}
        q={state.q}
        onSearch={state.setSearch}
        hasFilters={state.hasFilters}
        onClear={state.clear}
      >
        <ArchivedFilter
          value={state.filters.includeArchived ?? ''}
          onChange={(value) => state.setFilter('includeArchived', value)}
        />
      </ListToolbar>
      <DataTable
        caption={t('categories.title')}
        columns={columns}
        rows={rows}
        getRowId={(row) => row.category.id}
        getRowLabel={(row) => row.category.name}
        isLoading={all.isLoading}
        error={
          all.error ? { message: describe(all.error), requestId: all.error.requestId } : undefined
        }
        onRetry={() => void query.refetch()}
        rowActions={actions}
      />
      {sheet ? (
        <CategorySheet
          key={sheet.category?.id ?? 'new'}
          target={sheet}
          topLevel={topLevel}
          onClose={() => setSheet(null)}
        />
      ) : null}
      <ArchiveDialog
        open={archiving !== null}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
        title={t('categories.archiveTitle', { name: archiving?.name ?? '' })}
        description={t('categories.archiveBody')}
        confirmLabel={t('common.archive')}
        run={() => archive.mutateAsync({ id: archiving?.id ?? '' })}
        onDone={() => {
          notifySuccess(t('master.archived'));
          void invalidateApiPath(queryClient, '/api/v1/categories');
        }}
      />
    </>
  );
}
