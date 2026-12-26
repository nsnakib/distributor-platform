import { authSession } from '@distributor/api-client';
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import bn from '../../i18n/bn.json';
import en from '../../i18n/en.json';

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{(\w+)/g)].map((match) => match[1] ?? '').sort();

const leaves = (value: unknown, prefix = ''): [string, string][] =>
  typeof value === 'string'
    ? [[prefix, value]]
    : typeof value === 'object' && value !== null
      ? Object.entries(value).flatMap(([key, child]) =>
          leaves(child, prefix ? `${prefix}.${key}` : key),
        )
      : [];

describe('Sales navigation (FE-3.01)', () => {
  beforeEach(() => authSession.reset());

  it('shows orders, receivables and imports only to users with the permissions', async () => {
    signInWith([
      'orders.read',
      'orders.create',
      'orders.approve',
      'receivables.read',
      'imports.opening-balances',
    ]);
    await renderRoute('/');

    const nav = (await screen.findAllByRole('navigation', { name: 'Main' }))[0]!;
    expect(within(nav).getByText('Sales')).toBeInTheDocument();
    for (const name of ['Orders', 'New order', 'Order review', 'Receivables', 'Opening balances']) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    }
  });

  it('hides the whole group without any of them', async () => {
    signInWith(['catalogue.read']);
    await renderRoute('/');

    const nav = (await screen.findAllByRole('navigation', { name: 'Main' }))[0]!;
    expect(within(nav).queryByText('Sales')).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Orders' })).not.toBeInTheDocument();
  });

  it('shows only the order list to a user who may read but not change orders', async () => {
    signInWith(['orders.read']);
    await renderRoute('/');

    const nav = (await screen.findAllByRole('navigation', { name: 'Main' }))[0]!;
    expect(within(nav).getByRole('link', { name: 'Orders' })).toBeInTheDocument();
    for (const name of ['New order', 'Order review', 'Receivables', 'Opening balances']) {
      expect(within(nav).queryByRole('link', { name })).not.toBeInTheDocument();
    }
  });
});

describe('Bangla messages of orders and receivables', () => {
  it('use the same placeholders as English', () => {
    const bnByKey = new Map(
      leaves({ orders: bn.orders, receivables: bn.receivables, nav: bn.nav }),
    );
    const english = leaves({ orders: en.orders, receivables: en.receivables, nav: en.nav });
    expect(english.length).toBeGreaterThan(200);
    for (const [key, text] of english) {
      expect(placeholders(bnByKey.get(key) ?? ''), key).toEqual(placeholders(text));
    }
  });
});
