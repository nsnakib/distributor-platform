import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notification } from '../../../test/control-fixtures';
import { page, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

/** A tiny in-memory inbox behind the notification endpoints. */
const inbox = (
  initial = [
    notification(),
    notification({ id: 'n-2', title: 'Return waiting', body: 'RET-000012 needs a decision.' }),
  ],
) => {
  const items = initial.map((item) => ({ ...item }));
  const calls: string[] = [];
  const handlers = [
    http.get(api('/notifications/unread-count'), () =>
      HttpResponse.json({ count: items.filter((item) => item.readAt === null).length }),
    ),
    http.get(api('/notifications'), ({ request }) => {
      calls.push(`list${new URL(request.url).search}`);
      return HttpResponse.json(page(items));
    }),
    http.post(api('/notifications/:id/read'), ({ params }) => {
      calls.push(`read:${String(params.id)}`);
      const target = items.find((item) => item.id === params.id);
      if (target) target.readAt = '2026-12-22T04:00:00Z';
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(api('/notifications/read-all'), () => {
      calls.push('read-all');
      const marked = items.filter((item) => item.readAt === null).length;
      for (const item of items) item.readAt = '2026-12-22T04:00:00Z';
      return HttpResponse.json({ marked });
    }),
  ];
  return { items, calls, handlers };
};

describe('Notification bell (FE-7.03)', () => {
  beforeEach(() => authSession.reset());
  afterEach(() => vi.useRealTimers());

  it('shows the unread count on the bell, in its accessible name', async () => {
    signInWith([]);
    server.use(...inbox().handlers);
    await renderRoute('/account');
    expect(
      await screen.findByRole('button', { name: 'Notifications, 2 unread' }),
    ).toBeInTheDocument();
  });

  it('has a plain name when everything is read', async () => {
    signInWith([]);
    server.use(...inbox([notification({ readAt: '2026-12-22T00:00:00Z' })]).handlers);
    await renderRoute('/account');
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('polls the unread count every minute', async () => {
    signInWith([]);
    const box = inbox();
    server.use(...box.handlers);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderRoute('/account');
    await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    const first = box.items[0];
    if (first) first.readAt = '2026-12-22T04:00:00Z';
    await vi.advanceTimersByTimeAsync(61_000);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument(),
    );
  });

  it('does not load the list until the bell is opened, then shows the API texts as they are', async () => {
    signInWith([]);
    const box = inbox();
    server.use(...box.handlers);
    await renderRoute('/account');
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    expect(box.calls.filter((call) => call.startsWith('list'))).toHaveLength(1);
    const list = await screen.findByRole('list', { name: 'Notifications' });
    expect(within(list).getByText('Payment to verify')).toBeInTheDocument();
    expect(
      within(list).getByText('A field collection of 2,500.00 is waiting.'),
    ).toBeInTheDocument();
    expect(within(list).getByText('Return waiting')).toBeInTheDocument();
    expect(within(list).getAllByText('New')).toHaveLength(2);
  });

  it('marks one notification read and updates the count', async () => {
    signInWith([]);
    const box = inbox();
    server.use(...box.handlers);
    await renderRoute('/account');
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Mark read: Payment to verify' }),
    );
    await waitFor(() => expect(box.calls).toContain('read:n-1'));
    expect(
      await screen.findByRole('button', { name: 'Notifications, 1 unread' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Mark read: Payment to verify' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark read: Return waiting' })).toBeInTheDocument();
  });

  it('marks everything read', async () => {
    signInWith([]);
    const box = inbox();
    server.use(...box.handlers);
    await renderRoute('/account');
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(box.calls).toContain('read-all'));
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Mark all read' })).toBeDisabled(),
    );
  });

  it('says when there is nothing to read', async () => {
    signInWith([]);
    server.use(...inbox([]).handlers);
    await renderRoute('/account');
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications' }));
    expect(await screen.findByText('You have no notifications.')).toBeInTheDocument();
  });

  it('shows a retry when the list cannot be loaded', async () => {
    signInWith([]);
    let calls = 0;
    server.use(
      http.get(api('/notifications/unread-count'), () => HttpResponse.json({ count: 1 })),
      http.get(api('/notifications'), () => {
        calls += 1;
        return calls === 1
          ? problem(500, 'INTERNAL_ERROR')
          : HttpResponse.json(page([notification()]));
      }),
    );
    await renderRoute('/account');
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Payment to verify')).toBeInTheDocument();
  });

  it('loads more notifications with the cursor', async () => {
    signInWith([]);
    server.use(
      http.get(api('/notifications/unread-count'), () => HttpResponse.json({ count: 2 })),
      http.get(api('/notifications'), ({ request }) =>
        new URL(request.url).searchParams.has('cursor')
          ? HttpResponse.json(page([notification({ id: 'n-9', title: 'Older one' })]))
          : HttpResponse.json(page([notification()], 'c2')),
      ),
    );
    await renderRoute('/account');
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Older one')).toBeInTheDocument();
  });

  it('shows a toast when marking read fails and keeps the notification unread', async () => {
    signInWith([]);
    const box = inbox();
    server.use(
      http.post(api('/notifications/:id/read'), () => problem(500, 'INTERNAL_ERROR')),
      ...box.handlers,
    );
    await renderRoute('/account');
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Mark read: Payment to verify' }),
    );
    expect(await screen.findByText(/Something went wrong on our side/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Mark read: Payment to verify' }),
    ).toBeInTheDocument();
  });

  it('closes with Escape', async () => {
    signInWith([]);
    server.use(...inbox().handlers);
    await renderRoute('/account');
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    await screen.findByRole('list', { name: 'Notifications' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('list', { name: 'Notifications' })).not.toBeInTheDocument(),
    );
  });
});
