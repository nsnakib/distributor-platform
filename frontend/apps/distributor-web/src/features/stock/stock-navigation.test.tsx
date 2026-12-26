import { authSession } from '@distributor/api-client';
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';

describe('Stock navigation (FE-4.01)', () => {
  beforeEach(() => authSession.reset());

  it('shows only the stock entries the permissions allow', async () => {
    signInWith(['stock.read', 'stock.receive']);
    await renderRoute('/');

    const nav = (await screen.findAllByRole('navigation', { name: 'Main' }))[0]!;
    expect(within(nav).getByText('Stock', { selector: 'p, h2, span' })).toBeInTheDocument();
    for (const name of ['Stock ledger', 'Receive goods', 'Adjustments', 'Cycle counts']) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    }
    expect(within(nav).queryByRole('link', { name: 'Opening stock' })).not.toBeInTheDocument();
  });

  it('hides the whole group without stock permissions', async () => {
    signInWith(['catalogue.read']);
    await renderRoute('/');

    const nav = (await screen.findAllByRole('navigation', { name: 'Main' }))[0]!;
    expect(within(nav).queryByRole('link', { name: 'Stock ledger' })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Cycle counts' })).not.toBeInTheDocument();
  });

  it('offers the opening stock import to people who may run it', async () => {
    signInWith(['imports.opening-stock']);
    await renderRoute('/');

    const nav = (await screen.findAllByRole('navigation', { name: 'Main' }))[0]!;
    expect(within(nav).getByRole('link', { name: 'Opening stock' })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Adjustments' })).not.toBeInTheDocument();
  });
});
