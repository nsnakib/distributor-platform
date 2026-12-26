import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, useLocation, useSearchParams } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../i18n/setup';
import { DataTable, type DataTableColumn } from './data-table';
import { useListState } from './list-state';
import { FilterSelect, ListToolbar } from './list-toolbar';

interface Item {
  id: string;
  name: string;
  status: string;
}

const COLUMNS: DataTableColumn<Item>[] = [
  { id: 'name', header: 'Name', primary: true, sortField: 'name', cell: (row) => row.name },
  { id: 'status', header: 'Status', cell: (row) => row.status },
];

const makePage = (from: number, count: number): Item[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `id-${from + index}`,
    name: `Item ${from + index}`,
    status: 'ACTIVE',
  }));

/** Serves cursor pages and records the API query of every request. */
function Harness({ requests }: { requests: Record<string, string>[] }) {
  const urlParams = useSearchParams();
  const state = useListState(urlParams, { filters: ['status'], defaultSort: 'name' });
  const location = useLocation();
  const [loaded, setLoaded] = useState(2);
  const [queryKey, setQueryKey] = useState('');
  const key = JSON.stringify(state.query);
  // A new query (filters, sort, search) starts again from the first page, like the infinite query.
  if (key !== queryKey) {
    setQueryKey(key);
    setLoaded(2);
    requests.push({ ...state.query });
  }
  return (
    <div>
      <output data-testid="url">{location.search}</output>
      <ListToolbar
        searchLabel="Search products"
        q={state.q}
        onSearch={state.setSearch}
        hasFilters={state.hasFilters}
        onClear={state.clear}
      >
        <FilterSelect
          label="Status"
          value={state.filters.status ?? ''}
          onChange={(value) => state.setFilter('status', value)}
          options={[
            { value: 'ACTIVE', label: 'Active' },
            { value: 'ARCHIVED', label: 'Archived' },
          ]}
        />
      </ListToolbar>
      <DataTable
        caption="Items"
        columns={COLUMNS}
        rows={makePage(1, loaded)}
        getRowId={(row) => row.id}
        getRowLabel={(row) => row.name}
        sort={state.sort}
        onSortChange={state.setSort}
        hasNextPage={loaded < 5}
        onLoadMore={() => setLoaded((value) => value + 2)}
        rowActions={(row) => [{ id: 'edit', label: `Edit ${row.name}`, onSelect: vi.fn() }]}
      />
    </div>
  );
}

const renderTable = async (initialEntry = '/items', requests: Record<string, string>[] = []) => {
  const i18n = await createI18n({ messages: { en: {}, bn: {} }, language: 'en' });
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Harness requests={requests} />
      </MemoryRouter>
    </I18nextProvider>,
  );
  return requests;
};

describe('DataTable with URL state', () => {
  it('reads search, filter and sort from the URL', async () => {
    const requests = await renderTable('/items?q=mango&status=ARCHIVED&sort=-name');

    expect(screen.getByLabelText('Search products')).toHaveValue('mango');
    expect(screen.getByLabelText('Status')).toHaveValue('ARCHIVED');
    expect(requests.at(-1)).toEqual({ q: 'mango', status: 'ARCHIVED', sort: '-name' });
    expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
  });

  it('writes filters, search and sort to the URL and goes back to the first page', async () => {
    const user = userEvent.setup();
    const requests = await renderTable();
    expect(requests.at(-1)).toEqual({ sort: 'name' }); // default sort, not in the URL
    expect(screen.getByTestId('url')).toHaveTextContent('');

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(screen.getAllByRole('row')).toHaveLength(1 + 4);

    await user.selectOptions(screen.getByLabelText('Status'), 'ACTIVE');
    expect(screen.getByTestId('url')).toHaveTextContent('?status=ACTIVE');
    // Filters changed: back to the first page, no stale cursor.
    expect(screen.getAllByRole('row')).toHaveLength(1 + 2);
    expect(requests.at(-1)).toEqual({ status: 'ACTIVE', sort: 'name' });

    await user.type(screen.getByLabelText('Search products'), 'juice{Enter}');
    expect(screen.getByTestId('url')).toHaveTextContent('q=juice');
    expect(screen.getByTestId('url')).toHaveTextContent('status=ACTIVE');

    await user.click(screen.getByRole('button', { name: /Sort by Name/ }));
    expect(screen.getByTestId('url')).toHaveTextContent('sort=-name');
    expect(requests.at(-1)).toEqual({ q: 'juice', status: 'ACTIVE', sort: '-name' });
  });

  it('cycles ascending, descending and default on the sort header', async () => {
    const user = userEvent.setup();
    await renderTable('/items?sort=name');
    const header = () => screen.getByRole('columnheader', { name: /Name/ });
    expect(header()).toHaveAttribute('aria-sort', 'ascending');
    await user.click(within(header()).getByRole('button'));
    expect(header()).toHaveAttribute('aria-sort', 'descending');
    await user.click(within(header()).getByRole('button'));
    expect(screen.getByTestId('url')).toHaveTextContent('');
  });

  it('clears search and filters together', async () => {
    const user = userEvent.setup();
    await renderTable('/items?q=mango&status=ARCHIVED&sort=-name');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByTestId('url')).toHaveTextContent('?sort=-name');
    expect(screen.getByLabelText('Search products')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('paginates with Load more until the last page', async () => {
    const user = userEvent.setup();
    await renderTable();
    expect(screen.getByText('Showing 2 items')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(screen.getByText('Showing 6 items')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('offers row actions in a menu labelled with the row name', async () => {
    const user = userEvent.setup();
    await renderTable();
    await user.click(screen.getByRole('button', { name: 'Actions for Item 1' }));
    expect(await screen.findByRole('menuitem', { name: 'Edit Item 1' })).toBeInTheDocument();
  });
});

describe('DataTable states and layouts', () => {
  const renderPlain = async (props: Partial<Parameters<typeof DataTable<Item>>[0]> = {}) => {
    const i18n = await createI18n({ messages: { en: {}, bn: {} }, language: 'en' });
    return render(
      <I18nextProvider i18n={i18n}>
        <DataTable
          caption="Items"
          columns={COLUMNS}
          rows={makePage(1, 2)}
          getRowId={(row) => row.id}
          getRowLabel={(row) => row.name}
          {...props}
        />
      </I18nextProvider>,
    );
  };

  it('shows skeleton rows while loading', async () => {
    await renderPlain({ isLoading: true, rows: [] });
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
  });

  it('shows the empty state, or a custom one', async () => {
    const { unmount } = await renderPlain({ rows: [] });
    expect(screen.getByText('Nothing to show here yet.')).toBeInTheDocument();
    unmount();
    await renderPlain({ rows: [], empty: <p>Import your products</p> });
    expect(screen.getByText('Import your products')).toBeInTheDocument();
  });

  it('shows the error with the request id and a working Retry', async () => {
    const onRetry = vi.fn();
    await renderPlain({ rows: [], error: { message: 'Boom', requestId: 'req-1' }, onRetry });
    expect(screen.getByRole('alert')).toHaveTextContent('Boom');
    expect(screen.getByRole('alert')).toHaveTextContent('req-1');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  describe('on a phone', () => {
    beforeEach(() => {
      vi.stubGlobal(
        'matchMedia',
        vi.fn().mockImplementation((query: string) => ({
          matches: false,
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        })),
      );
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('renders cards with the primary column as title instead of a table', async () => {
      await renderPlain({ rowActions: () => [{ id: 'a', label: 'Edit', onSelect: vi.fn() }] });
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      const list = screen.getByRole('list', { name: 'Items' });
      const cards = within(list).getAllByRole('listitem');
      expect(cards).toHaveLength(2);
      expect(within(cards[0]!).getByText('Item 1')).toBeInTheDocument();
      expect(within(cards[0]!).getByText('Status')).toBeInTheDocument();
      await waitFor(() =>
        expect(
          within(cards[0]!).getByRole('button', { name: 'Actions for Item 1' }),
        ).toBeInTheDocument(),
      );
    });
  });
});
