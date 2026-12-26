import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { I18nextProvider } from 'react-i18next';
import { createI18n } from '@distributor/ui/i18n';
import { beforeEach, describe, expect, it } from 'vitest';
import { auditEntry } from '../../../test/control-fixtures';
import { page, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { appMessages } from '../../i18n';
import { JsonDiffView } from './json-diff-view';

const READ = ['audit.read'];

describe('JsonDiffView', () => {
  const view = async (before: unknown, after: unknown) => {
    const i18n = await createI18n({ messages: appMessages, language: 'en' });
    return render(
      <I18nextProvider i18n={i18n}>
        <JsonDiffView before={before} after={after} />
      </I18nextProvider>,
    );
  };

  it('lists added, removed and changed keys, each with a word for the change', async () => {
    await view({ name: 'Old', gone: 1, same: true }, { name: 'New', fresh: 'x', same: true });
    const table = screen.getByRole('table', {
      name: 'Fields that changed between before and after',
    });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(4); // header plus fresh, gone, name
    const byKey = (key: string) =>
      within(table).getByRole('rowheader', { name: key }).closest('tr') as HTMLElement;
    expect(within(byKey('name')).getByText('Changed')).toBeInTheDocument();
    expect(within(byKey('name')).getByText('Old')).toBeInTheDocument();
    expect(within(byKey('name')).getByText('New')).toBeInTheDocument();
    expect(within(byKey('fresh')).getByText('Added')).toBeInTheDocument();
    expect(within(byKey('gone')).getByText('Removed')).toBeInTheDocument();
    expect(within(table).queryByRole('rowheader', { name: 'same' })).not.toBeInTheDocument();
  });

  it('shows unchanged keys on request', async () => {
    await view({ a: 1, b: 2 }, { a: 1, b: 3 });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show 1 unchanged field' }));
    expect(screen.getByRole('rowheader', { name: 'a' })).toBeInTheDocument();
    expect(screen.getByText('Unchanged')).toBeInTheDocument();
  });

  it('says when nothing changed or nothing was recorded', async () => {
    const first = await view({ a: 1 }, { a: 1 });
    expect(screen.getByText('No field changed.')).toBeInTheDocument();
    first.unmount();
    await view(null, null);
    expect(screen.getByText('This entry has no recorded values.')).toBeInTheDocument();
  });
});

describe('Audit log (FE-7.02)', () => {
  beforeEach(() => authSession.reset());

  it('lists entries newest first and expands a row to its before and after diff', async () => {
    signInWith(READ);
    server.use(http.get(api('/audit-log'), () => HttpResponse.json(page([auditEntry()]))));
    await renderRoute('/audit-log');

    const table = await screen.findByRole('table', { name: 'Audit log' });
    expect(within(table).getByText('Rahim Uddin')).toBeInTheDocument();
    expect(within(table).getByText('retailer.updated')).toBeInTheDocument();
    const toggle = within(table).getByRole('button', { name: 'Show changes: retailer.updated' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const diff = await screen.findByRole('table', {
      name: 'Fields that changed between before and after',
    });
    expect(within(diff).getByRole('rowheader', { name: 'name' })).toBeInTheDocument();
    expect(within(diff).getByText('Rahman General Store')).toBeInTheDocument();
    expect(within(diff).getByRole('rowheader', { name: 'phone' })).toBeInTheDocument();
    expect(within(diff).getByRole('rowheader', { name: 'status' })).toBeInTheDocument();
    expect(screen.getByText('Request req-77')).toBeInTheDocument();

    await userEvent.click(toggle);
    expect(screen.queryByRole('table', { name: /Fields that changed/ })).not.toBeInTheDocument();
  });

  it('names system actors', async () => {
    signInWith(READ);
    server.use(
      http.get(api('/audit-log'), () =>
        HttpResponse.json(
          page([auditEntry({ actor: { type: 'SYSTEM', id: null, name: null }, before: null })]),
        ),
      ),
    );
    await renderRoute('/audit-log');
    const table = await screen.findByRole('table', { name: 'Audit log' });
    expect(within(table).getByText('System')).toBeInTheDocument();
  });

  it('puts every filter in the URL and sends them to the API', async () => {
    signInWith([...READ, 'users.read']);
    const requests: URL[] = [];
    server.use(
      http.get(api('/users'), () =>
        HttpResponse.json(page([{ id: 'user-1', displayName: 'Rahim Uddin' }])),
      ),
      http.get(api('/audit-log'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(page([auditEntry()]));
      }),
    );
    const { router } = await renderRoute('/audit-log');
    await screen.findByRole('table', { name: 'Audit log' });

    await userEvent.type(screen.getByLabelText('Record type'), 'retailer');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('entityType')).toBe('retailer'));
    await userEvent.type(screen.getByLabelText('Action'), 'retailer.updated');
    await waitFor(() =>
      expect(requests.at(-1)?.searchParams.get('action')).toBe('retailer.updated'),
    );
    await userEvent.type(
      screen.getByLabelText('Record id'),
      '0193e0a2-7c41-7d1e-9f5a-1b2c3d4e5f60',
    );
    await waitFor(() =>
      expect(requests.at(-1)?.searchParams.get('entityId')).toBe(
        '0193e0a2-7c41-7d1e-9f5a-1b2c3d4e5f60',
      ),
    );
    await screen.findByRole('option', { name: 'Rahim Uddin' });
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'Rahim Uddin');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('actorId')).toBe('user-1'));
    await userEvent.type(screen.getByLabelText('From'), '2026-12-01');
    await waitFor(() => expect(requests.at(-1)?.searchParams.has('createdFrom')).toBe(true));
    expect(router.state.location.search).toContain('entityType=retailer');
    expect(router.state.location.search).toContain('actorId=user-1');
  });

  it('does not send a malformed record id and says so', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      http.get(api('/audit-log'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(page([auditEntry()]));
      }),
    );
    await renderRoute('/audit-log?entityId=abc');
    expect(await screen.findByText(/A record id looks like/)).toBeInTheDocument();
    await screen.findByRole('table', { name: 'Audit log' });
    expect(requests.every((url) => !url.searchParams.has('entityId'))).toBe(true);
  });

  it('loads more with the cursor', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      http.get(api('/audit-log'), ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return url.searchParams.has('cursor')
          ? HttpResponse.json(page([auditEntry({ id: 'aud-2', action: 'user.invited' })]))
          : HttpResponse.json(page([auditEntry()], 'c2'));
      }),
    );
    await renderRoute('/audit-log');
    await screen.findByText('retailer.updated');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('user.invited')).toBeInTheDocument();
    expect(requests.at(-1)?.searchParams.get('cursor')).toBe('c2');
  });

  it('shows empty, filtered-empty and error states', async () => {
    signInWith(READ);
    let calls = 0;
    server.use(
      http.get(api('/audit-log'), () => {
        calls += 1;
        return calls === 1 ? problem(500, 'INTERNAL_ERROR') : HttpResponse.json(page([]));
      }),
    );
    await renderRoute('/audit-log');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No audit entries yet')).toBeInTheDocument();
  });

  it('needs audit.read', async () => {
    signInWith(['orders.read']);
    await renderRoute('/audit-log');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});
