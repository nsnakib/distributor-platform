import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { category, page, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const tree = [
  category(),
  category({ id: 'cat-2', code: 'SODA', name: 'Soft drinks', parentId: 'cat-1', level: 2 }),
  category({ id: 'cat-3', code: 'SNK', name: 'Snacks' }),
];

describe('Categories (FE-2.03)', () => {
  beforeEach(() => authSession.reset());

  it('shows the two-level tree with the children under their parent', async () => {
    signInWith(['catalogue.read']);
    server.use(
      http.get(api('/categories'), () => HttpResponse.json(page([tree[2]!, tree[1]!, tree[0]!]))),
    );
    await renderRoute('/master/categories');

    const table = await screen.findByRole('table', { name: 'Categories' });
    await within(table).findByText('Soft drinks');
    const names = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[0]?.textContent ?? '');
    expect(names.findIndex((n) => n.includes('Soft drinks'))).toBe(
      names.findIndex((n) => n.includes('Beverages')) + 1,
    );
    expect(screen.queryByRole('button', { name: 'New category' })).not.toBeInTheDocument();
  });

  it('creates a subcategory with its parent and explains the depth limit', async () => {
    signInWith(['catalogue.read', 'catalogue.manage']);
    const post = vi.fn();
    server.use(
      http.get(api('/categories'), () => HttpResponse.json(page(tree))),
      http.post(api('/categories'), async ({ request }) => {
        post(await request.json());
        return post.mock.calls.length === 1
          ? problem(422, 'CATEGORY_DEPTH_EXCEEDED')
          : HttpResponse.json(
              category({ id: 'cat-9', code: 'JUICE', name: 'Juice', parentId: 'cat-1', level: 2 }),
              {
                status: 201,
              },
            );
      }),
    );
    await renderRoute('/master/categories');
    await screen.findByText('Soft drinks');

    await userEvent.click(await screen.findByRole('button', { name: 'New category' }));
    const sheet = await screen.findByRole('dialog', { name: 'New category' });
    await userEvent.type(within(sheet).getByLabelText('Code'), 'JUICE');
    await userEvent.type(within(sheet).getByLabelText('Name'), 'Juice');
    await userEvent.selectOptions(within(sheet).getByLabelText('Parent category'), 'Beverages');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Categories can only be two levels deep.')).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post).toHaveBeenLastCalledWith({ code: 'JUICE', name: 'Juice', parentId: 'cat-1' });
  });

  describe('moving a category', () => {
    const editSheet = async (rowName: string) => {
      await userEvent.click(await screen.findByRole('button', { name: `Actions for ${rowName}` }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
      return screen.findByRole('dialog', { name: 'Edit category' });
    };
    const optionNames = (select: HTMLElement) =>
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent);

    it('offers only other top-level categories and moves it under the chosen parent', async () => {
      signInWith(['catalogue.read', 'catalogue.manage']);
      const patch = vi.fn();
      server.use(
        http.get(api('/categories'), () => HttpResponse.json(page(tree))),
        http.patch(api('/categories/cat-3'), async ({ request }) => {
          patch({ body: await request.json(), ifMatch: request.headers.get('If-Match') });
          return HttpResponse.json(
            category({ id: 'cat-3', code: 'SNK', name: 'Snacks', parentId: 'cat-1', level: 2 }),
          );
        }),
      );
      await renderRoute('/master/categories');
      await screen.findByText('Soft drinks');

      const sheet = await editSheet('Snacks');
      const parent = within(sheet).getByLabelText('Parent category');
      // Not itself, not a subcategory; the empty option moves it to the top level.
      expect(optionNames(parent)).toEqual(['Top level', 'Beverages']);
      expect(parent).toHaveValue('');
      await userEvent.selectOptions(parent, 'Beverages');
      await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(patch).toHaveBeenCalled());
      expect(patch).toHaveBeenCalledWith({ body: { parentId: 'cat-1' }, ifMatch: '"1"' });
    });

    it('sends null to make a subcategory top level', async () => {
      signInWith(['catalogue.read', 'catalogue.manage']);
      const patch = vi.fn();
      server.use(
        http.get(api('/categories'), () => HttpResponse.json(page(tree))),
        http.patch(api('/categories/cat-2'), async ({ request }) => {
          patch(await request.json());
          return HttpResponse.json(
            category({ id: 'cat-2', code: 'SODA', name: 'Soft drinks', version: 2 }),
          );
        }),
      );
      await renderRoute('/master/categories');
      await screen.findByText('Soft drinks');

      const sheet = await editSheet('Soft drinks');
      const parent = within(sheet).getByLabelText('Parent category');
      await waitFor(() => expect(parent).toHaveValue('cat-1'));
      await userEvent.selectOptions(parent, 'Top level');
      await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(patch).toHaveBeenCalledWith({ parentId: null }));
    });

    it('keeps a category with subcategories at the top level', async () => {
      signInWith(['catalogue.read', 'catalogue.manage']);
      server.use(http.get(api('/categories'), () => HttpResponse.json(page(tree))));
      await renderRoute('/master/categories');
      await screen.findByText('Soft drinks');

      const sheet = await editSheet('Beverages');
      const parent = within(sheet).getByLabelText('Parent category');
      await waitFor(() => expect(parent).toBeDisabled());
      expect(optionNames(parent)).toEqual(['Top level']);
      expect(within(sheet).getByText(/has subcategories, so it must stay top level/)).toBeVisible();
    });

    it('shows the depth rule when the server refuses the move (422)', async () => {
      signInWith(['catalogue.read', 'catalogue.manage']);
      server.use(
        http.get(api('/categories'), () => HttpResponse.json(page(tree))),
        http.patch(api('/categories/cat-3'), () => problem(422, 'CATEGORY_DEPTH_EXCEEDED')),
      );
      await renderRoute('/master/categories');
      await screen.findByText('Soft drinks');

      const sheet = await editSheet('Snacks');
      await userEvent.selectOptions(within(sheet).getByLabelText('Parent category'), 'Beverages');
      await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));

      expect(
        await within(sheet).findByText('Categories can only be two levels deep.'),
      ).toBeInTheDocument();
      expect(sheet).toBeInTheDocument();
    });
  });
});
