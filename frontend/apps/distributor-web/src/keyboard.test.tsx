import { authSession } from '@distributor/api-client';
import { api } from '@distributor/api-client/testing';
import { notifyError } from '@distributor/ui';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { notification } from '../test/control-fixtures';
import { category, page, signInWith } from '../test/fixtures';
import { renderRoute } from '../test/render';
import { server } from '../test/setup';

beforeEach(() => authSession.reset());

/** FE-9.01: keyboard operation, focus handling and live regions of the shared frame. */
describe('Keyboard and screen reader behaviour of the staff app', () => {
  it('the skip link is the first stop and moves to the main region', async () => {
    signInWith(['catalogue.read']);
    await renderRoute('/');
    await screen.findByRole('heading', { level: 1 });
    await userEvent.tab();
    const skip = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute('href', '#main');
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(main).toHaveAttribute('tabindex', '-1'); // focusable by script, not a tab stop
  });

  it('a dialog takes focus, keeps it inside, closes with Escape and gives focus back', async () => {
    signInWith(['catalogue.read', 'catalogue.manage']);
    server.use(http.get(api('/categories'), () => HttpResponse.json(page([category()]))));
    await renderRoute('/master/categories');
    await screen.findByText('Beverages');

    const trigger = await screen.findByRole('button', { name: 'New category' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'New category' });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    for (let step = 0; step < 14; step += 1) {
      await userEvent.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    for (let step = 0; step < 3; step += 1) {
      await userEvent.tab({ shift: true });
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('the notification bell opens from the keyboard, focus moves in, Escape returns it', async () => {
    signInWith([]);
    server.use(
      http.get(api('/notifications/unread-count'), () => HttpResponse.json({ count: 2 })),
      http.get(api('/notifications'), () =>
        HttpResponse.json(page([notification(), notification({ id: 'n-2', title: 'Second' })])),
      ),
    );
    await renderRoute('/');
    const bell = await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    bell.focus();
    await userEvent.keyboard('{Enter}');
    const popover = await screen.findByRole('dialog', { name: 'Notifications' });
    await within(popover).findByRole('list', { name: 'Notifications' });
    expect(popover).toContainElement(document.activeElement as HTMLElement);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(bell).toHaveFocus();
  });

  it('announces new notifications in a polite live region, but not the first count', async () => {
    signInWith([]);
    let count = 1;
    server.use(http.get(api('/notifications/unread-count'), () => HttpResponse.json({ count })));
    const view = await renderRoute('/');
    await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    const live = screen
      .getAllByRole('status')
      .find(
        (element) =>
          element.getAttribute('aria-live') === 'polite' && element.className.includes('sr-only'),
      );
    expect(live).toBeDefined();
    expect(live).toBeEmptyDOMElement();

    count = 4;
    await act(async () => {
      await view.queryClient.invalidateQueries();
    });
    await screen.findByRole('button', { name: 'Notifications, 4 unread' });
    await waitFor(() => expect(live).toHaveTextContent('3 new notifications'));
  });

  it('moves focus to the main region and retitles the page after a navigation', async () => {
    signInWith(['catalogue.read']);
    server.use(http.get(api('/categories'), () => HttpResponse.json(page([category()]))));
    await renderRoute('/');
    await screen.findByRole('heading', { level: 1, name: /Welcome/ });
    expect(document.activeElement).toBe(document.body);

    const nav = screen.getAllByRole('navigation', { name: 'Main' })[0]!;
    await userEvent.click(await within(nav).findByRole('link', { name: 'Categories' }));
    await screen.findByRole('heading', { level: 1, name: 'Categories' });
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
    expect(document.title).toBe('Categories | Distributor Platform');
  });

  it('toasts are announced: a polite live region with translated names', async () => {
    signInWith([]);
    await renderRoute('/');
    await screen.findByRole('heading', { level: 1 });
    act(() => {
      notifyError('Could not save');
    });
    const region = await screen.findByRole('region', { name: /^Messages/ });
    expect(region).toHaveAttribute('aria-live', 'polite');
    await within(region).findByText('Could not save');
    expect(within(region).getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });
});
