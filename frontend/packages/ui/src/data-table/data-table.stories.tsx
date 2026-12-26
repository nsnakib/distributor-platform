import type { Meta, StoryObj } from '@storybook/react-vite';
import { Badge } from '../components/badge';
import { DataTable, type DataTableColumn } from './data-table';

interface Product {
  id: string;
  sku: string;
  name: string;
  status: 'ACTIVE' | 'ARCHIVED';
}

const rows: Product[] = [
  { id: '1', sku: 'MNG-250', name: 'Mango juice 250 ml', status: 'ACTIVE' },
  { id: '2', sku: 'ORG-250', name: 'আমের জুস ২৫০ মি.লি.', status: 'ACTIVE' },
  { id: '3', sku: 'OLD-001', name: 'Discontinued syrup', status: 'ARCHIVED' },
];

const columns: DataTableColumn<Product>[] = [
  { id: 'sku', header: 'SKU', sortField: 'sku', cell: (row) => row.sku },
  { id: 'name', header: 'Name', primary: true, sortField: 'name', cell: (row) => row.name },
  {
    id: 'status',
    header: 'Status',
    cell: (row) => (
      <Badge variant={row.status === 'ACTIVE' ? 'success' : 'secondary'}>{row.status}</Badge>
    ),
  },
];

const noop = () => {};

const meta = {
  title: 'Patterns/DataTable',
  component: DataTable<Product>,
  args: {
    caption: 'Products',
    columns,
    rows,
    getRowId: (row: Product) => row.id,
    getRowLabel: (row: Product) => row.name,
    sort: 'name',
    onSortChange: noop,
    onLoadMore: noop,
    onRetry: noop,
  },
} satisfies Meta<typeof DataTable<Product>>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { layout: 'table' } };

export const WithRowActionsAndMore: Story = {
  args: {
    layout: 'table',
    hasNextPage: true,
    rowActions: (row) => [
      { id: 'edit', label: 'Edit', onSelect: noop },
      {
        id: 'archive',
        label: 'Archive',
        destructive: true,
        hidden: row.status === 'ARCHIVED',
        onSelect: noop,
      },
    ],
  },
};

export const PhoneCards: Story = {
  args: {
    layout: 'cards',
    rowActions: () => [{ id: 'edit', label: 'Edit', onSelect: noop }],
  },
};

export const Loading: Story = { args: { isLoading: true, rows: [] } };

export const Empty: Story = { args: { rows: [] } };

export const ErrorState: Story = {
  args: {
    rows: [],
    error: { message: "Couldn't connect. Your changes are kept. Retry.", requestId: 'req-42' },
  },
};
