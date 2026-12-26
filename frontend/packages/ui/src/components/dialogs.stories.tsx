import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Button } from './button';
import { ConfirmDialog } from './confirm-dialog';
import { ConflictDialog } from './conflict-dialog';
import { Field } from './field';
import { FormDialog } from './form-dialog';
import { Input } from './input';
import { FormSheet, SideSheet } from './side-sheet';

const meta = {
  title: 'Patterns/Dialogs and side sheet',
  parameters: { layout: 'padded' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Confirm: Story = {
  render: () => (
    <ConfirmDialog
      open
      onOpenChange={() => {}}
      destructive
      title="Archive Mango juice?"
      description="It disappears from lists and can't be ordered. You can restore it later."
      confirmLabel="Archive"
      onConfirm={() => {}}
    />
  ),
};

export const Form: Story = {
  render: () => (
    <FormDialog
      open
      onOpenChange={() => {}}
      title="Add unit"
      description="For example CASE with 24 pieces."
      formId="unit-form"
      submitLabel="Add unit"
    >
      <form id="unit-form" className="grid gap-4" onSubmit={(event) => event.preventDefault()}>
        <Field label="Unit name">{(control) => <Input {...control} defaultValue="CASE" />}</Field>
        <Field label="Pieces per unit">
          {(control) => <Input {...control} inputMode="numeric" defaultValue="24" />}
        </Field>
      </form>
    </FormDialog>
  ),
};

export const Conflict: Story = {
  render: () => (
    <ConflictDialog
      open
      onReload={() => {}}
      onKeepMine={() => {}}
      changes={[
        {
          id: 'name',
          label: 'Name',
          mine: 'Mango juice 250 ml',
          latest: 'Mango drink',
          collides: true,
        },
        { id: 'barcode', label: 'Barcode', mine: '8901234567890', latest: '—' },
      ]}
    />
  ),
};

export const Sheet: Story = {
  render: () => (
    <SideSheet
      open
      onOpenChange={() => {}}
      title="Tax rate"
      description="Applies to orders priced after the change."
      footer={<Button>Save</Button>}
    >
      <p>Content</p>
    </SideSheet>
  ),
};

function SheetWithForm() {
  const [open, setOpen] = useState(true);
  return (
    <FormSheet
      open={open}
      onOpenChange={setOpen}
      title="New warehouse"
      formId="warehouse-form"
      submitLabel="Create"
    >
      <form id="warehouse-form" className="grid gap-4" onSubmit={(event) => event.preventDefault()}>
        <Field label="Code">{(control) => <Input {...control} />}</Field>
        <Field label="Name">{(control) => <Input {...control} />}</Field>
      </form>
    </FormSheet>
  );
}

export const SheetForm: Story = { render: () => <SheetWithForm /> };
