import { authSession } from '@distributor/api-client';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { signInWith } from '../../test/fixtures';
import { renderRoute } from '../../test/render';

describe('Navigation groups (FE-2.03)', () => {
  beforeEach(() => authSession.reset());

  it('shows only the groups and entries the permissions allow', async () => {
    signInWith(['catalogue.read', 'pricing.read', 'settings.read']);
    await renderRoute('/');

    const nav = (await screen.findAllByRole('navigation', { name: 'Main' }))[0]!;
    expect(within(nav).getByText('Master data')).toBeInTheDocument();
    for (const name of [
      'Products',
      'Categories',
      'Price lists',
      'Discount rules',
      'Tax rates',
      'General',
    ]) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    }
    for (const name of ['Retailers', 'Warehouses', 'Routes', 'Import data', 'Users']) {
      expect(within(nav).queryByRole('link', { name })).not.toBeInTheDocument();
    }
    // No access entries at all: the whole group heading is hidden too.
    expect(within(nav).queryByText('Users and access')).not.toBeInTheDocument();
  });

  it('opens every entry from "More" on phones', async () => {
    signInWith(['retailers.read', 'routes.read', 'imports.catalogue']);
    await renderRoute('/');

    await userEvent.click(await screen.findByRole('button', { name: 'More' }));
    const sheet = await screen.findByRole('dialog', { name: 'More' });
    const all = within(sheet).getByRole('navigation', { name: 'All sections' });
    expect(within(all).getByRole('link', { name: 'Routes' })).toBeInTheDocument();
    expect(within(all).getByRole('link', { name: 'Import data' })).toBeInTheDocument();
    expect(within(all).getByRole('link', { name: 'My account' })).toBeInTheDocument();
  });
});
