import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from './button';
import { EmptyState, ErrorState, NotFoundState, PageSkeleton, PermissionDenied } from './states';

const meta = {
  title: 'Patterns/States',
  parameters: { layout: 'padded' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  render: () => (
    <EmptyState
      title="No products yet"
      description="Import a CSV or add your first product."
      action={<Button>Import products</Button>}
    />
  ),
};
export const Error: Story = {
  render: () => <ErrorState requestId="req-7" onRetry={() => {}} />,
};
export const Forbidden: Story = { render: () => <PermissionDenied /> };
export const NotFound: Story = { render: () => <NotFoundState /> };
export const Loading: Story = { render: () => <PageSkeleton /> };
