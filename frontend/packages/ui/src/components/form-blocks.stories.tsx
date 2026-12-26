import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Button } from './button';
import { DecimalInput } from './decimal-input';
import { Field } from './field';
import { CheckboxField, CheckboxGroup, FormActions, FormError, FormSection } from './form-blocks';
import { Input, NativeSelect } from './input';

const meta = {
  title: 'Patterns/Form building blocks',
  parameters: { layout: 'padded' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

function ProductFormExample({ withErrors = false }: { withErrors?: boolean }) {
  const [days, setDays] = useState<string[]>(['1', '3']);
  const [active, setActive] = useState(true);
  return (
    <form className="grid max-w-3xl gap-6" onSubmit={(event) => event.preventDefault()} noValidate>
      <FormError message={withErrors ? 'Check the highlighted fields.' : undefined} />
      <FormSection title="Basics" description="Shown on orders and invoices.">
        <Field label="SKU" error={withErrors ? 'This SKU is already used.' : undefined}>
          {(control) => <Input {...control} defaultValue="MNG-250" />}
        </Field>
        <Field label="Name">{(control) => <Input {...control} defaultValue="Mango juice" />}</Field>
        <Field label="Category">
          {(control) => (
            <NativeSelect {...control} defaultValue="drinks">
              <option value="drinks">Drinks</option>
              <option value="snacks">Snacks</option>
            </NativeSelect>
          )}
        </Field>
        <Field label="Price" hint="Whole and decimal digits, no currency symbol.">
          {(control) => <DecimalInput {...control} suffix="BDT" defaultValue="125.50" />}
        </Field>
        <Field label="Discount">
          {(control) => <DecimalInput {...control} suffix="%" defaultValue="5.00" />}
        </Field>
      </FormSection>
      <FormSection title="Visit days">
        <CheckboxGroup
          legend="Visit days"
          layout="inline"
          value={days}
          onChange={setDays}
          options={[
            { value: '1', label: 'Mon' },
            { value: '2', label: 'Tue' },
            { value: '3', label: 'Wed' },
          ]}
          error={withErrors ? 'Choose at least one day.' : undefined}
        />
        <CheckboxField
          label="Active"
          hint="Inactive products can't be ordered."
          checked={active}
          onCheckedChange={setActive}
        />
      </FormSection>
      <FormActions>
        <Button type="submit">Save</Button>
        <Button type="button" variant="outline">
          Cancel
        </Button>
      </FormActions>
    </form>
  );
}

export const Form: Story = { render: () => <ProductFormExample /> };
export const FormWithErrors: Story = { render: () => <ProductFormExample withErrors /> };
