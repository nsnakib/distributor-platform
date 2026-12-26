import type { PickTask } from '@distributor/api-client';
import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { product, signInWith } from '../../../test/fixtures';
import { pickLine, pickTask } from '../../../test/fulfilment-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { productHandlers } from '../../../test/stock-fixtures';

const PICKER = ['picking.perform', 'catalogue.read'];
const PRODUCTS = [
  product(),
  product({
    id: 'prod-2',
    sku: 'WATER-1L',
    name: 'Water 1 l',
    barcode: '8900000000002',
    units: [],
  }),
];

/** A task the test can change between requests (`current.task`). */
const serve = (initial: PickTask) => {
  const current = { task: initial };
  server.use(
    ...productHandlers(PRODUCTS),
    http.get(api('/pick-tasks/pt-1'), () => HttpResponse.json(current.task)),
  );
  return current;
};

const inProgress = (overrides: Partial<PickTask> = {}) =>
  pickTask({
    status: 'IN_PROGRESS',
    assigneeId: 'me',
    startedAt: '2026-12-15T09:00:00Z',
    ...overrides,
  });

const quantityInput = (name: string) =>
  screen.getByRole<HTMLInputElement>('textbox', { name: `Picked quantity for ${name}` });

describe('Pick task: start, scan and record (FE-5.01)', () => {
  beforeEach(() => authSession.reset());

  it('shows the lines read-only until the task is started, then starts it with an Idempotency-Key', async () => {
    signInWith(PICKER);
    const current = serve(pickTask());
    const starts: (string | null)[] = [];
    server.use(
      http.post(api('/pick-tasks/pt-1/start'), ({ request }) => {
        starts.push(request.headers.get('Idempotency-Key'));
        current.task = inProgress();
        return HttpResponse.json(current.task);
      }),
    );
    await renderRoute('/pick-tasks/pt-1');

    expect(await screen.findByRole('heading', { name: 'SO-000123' })).toBeInTheDocument();
    expect(screen.getByText('Cola 250 ml')).toBeInTheDocument();
    expect(screen.getByText('Water 1 l')).toBeInTheDocument();
    // 48 PCS is 2 CASE (24 each) for the cola; the water has no larger unit.
    expect(await screen.findByText('2 CASE')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Picked quantity/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete and pack' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Start picking' }));

    await waitFor(() => expect(starts).toHaveLength(1));
    expect(starts[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(
      await screen.findByRole('textbox', { name: 'Picked quantity for Cola 250 ml' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start picking' })).not.toBeInTheDocument();
  });

  it('marks free goods lines', async () => {
    signInWith(PICKER);
    serve(
      inProgress({
        lines: [pickLine(), pickLine({ id: 'pl-free', isFree: true, quantityToPickBase: 2 })],
      }),
    );
    await renderRoute('/pick-tasks/pt-1');
    expect(await screen.findByText('Free goods')).toBeInTheDocument();
  });

  it('focuses the line a scanned SKU or barcode belongs to', async () => {
    signInWith(PICKER);
    serve(inProgress());
    await renderRoute('/pick-tasks/pt-1');
    const scan = await screen.findByLabelText('Scan barcode or SKU');

    await userEvent.type(scan, 'water-1l{Enter}');
    await waitFor(() => expect(quantityInput('Water 1 l')).toHaveFocus());
    expect(screen.getByText('Water 1 l: quantity field selected.')).toBeInTheDocument();
    expect(scan).toHaveValue('');

    // The cola's own barcode (from the product record) finds the cola line.
    await userEvent.type(scan, '8901234567890{Enter}');
    await waitFor(() => expect(quantityInput('Cola 250 ml')).toHaveFocus());
    expect(document.querySelector('[data-state="scanned"]')).toHaveTextContent('Cola 250 ml');

    await userEvent.type(scan, 'NOPE-1{Enter}');
    expect(await screen.findByText('No line matches "NOPE-1".')).toBeInTheDocument();
  });

  it('needs a reason whenever less than required is picked, then records the line', async () => {
    signInWith(PICKER);
    const current = serve(inProgress());
    const bodies: unknown[] = [];
    server.use(
      http.post(api('/pick-tasks/pt-1/lines/pl-1/pick'), async ({ request }) => {
        bodies.push(await request.json());
        current.task = inProgress({
          linesRecorded: 1,
          lines: [
            pickLine({ quantityPickedBase: 40, shortReason: 'DAMAGED' }),
            ...inProgress().lines.slice(1),
          ],
        });
        return HttpResponse.json(current.task.lines[0]);
      }),
    );
    await renderRoute('/pick-tasks/pt-1');
    await screen.findByRole('textbox', { name: 'Picked quantity for Cola 250 ml' });

    await userEvent.type(quantityInput('Cola 250 ml'), '40');
    const reason = await screen.findByLabelText('Why less was picked (Cola 250 ml)');
    await userEvent.click(screen.getByRole('button', { name: 'Record Cola 250 ml' }));
    expect(await screen.findByText('Choose why less was picked.')).toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await userEvent.selectOptions(reason, 'Damaged');
    await userEvent.type(screen.getByLabelText('Note for Cola 250 ml (optional)'), 'Crate broke');
    await userEvent.click(screen.getByRole('button', { name: 'Record Cola 250 ml' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      quantityPickedBase: 40,
      shortReason: 'DAMAGED',
      note: 'Crate broke',
    });
    expect(await screen.findByText('Recorded')).toBeInTheDocument();
    expect(screen.getByText('Damaged', { selector: 'span' })).toBeInTheDocument();
  });

  it('records a full pick with the steppers and sends no reason', async () => {
    signInWith(PICKER);
    serve(inProgress());
    const bodies: unknown[] = [];
    server.use(
      http.post(api('/pick-tasks/pt-1/lines/pl-2/pick'), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(pickLine({ id: 'pl-2', quantityPickedBase: 12 }));
      }),
    );
    await renderRoute('/pick-tasks/pt-1');
    await screen.findByRole('textbox', { name: 'Picked quantity for Water 1 l' });

    await userEvent.click(screen.getByRole('button', { name: 'Increase Water 1 l' }));
    await userEvent.click(screen.getByRole('button', { name: 'Increase Water 1 l' }));
    expect(quantityInput('Water 1 l')).toHaveValue('2');
    await userEvent.click(screen.getByRole('button', { name: 'Decrease Water 1 l' }));
    expect(quantityInput('Water 1 l')).toHaveValue('1');
    expect(screen.getByLabelText('Why less was picked (Water 1 l)')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Pick the full quantity of Water 1 l' }),
    );
    expect(quantityInput('Water 1 l')).toHaveValue('12');
    expect(screen.queryByLabelText('Why less was picked (Water 1 l)')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Record Water 1 l' }));

    await waitFor(() => expect(bodies).toEqual([{ quantityPickedBase: 12 }]));
  });

  it('refuses a quantity above the requirement before asking the server', async () => {
    signInWith(PICKER);
    serve(inProgress());
    const record = vi.fn();
    server.use(
      http.post(api('/pick-tasks/pt-1/lines/pl-1/pick'), () => {
        record();
        return HttpResponse.json(pickLine());
      }),
    );
    await renderRoute('/pick-tasks/pt-1');
    await screen.findByRole('textbox', { name: 'Picked quantity for Cola 250 ml' });

    await userEvent.type(quantityInput('Cola 250 ml'), '49');
    await userEvent.click(screen.getByRole('button', { name: 'Record Cola 250 ml' }));
    expect(await screen.findByText('At most 48 can be picked for this line.')).toBeInTheDocument();
    expect(record).not.toHaveBeenCalled();
  });

  it('shows the server limit when PICK_QUANTITY_EXCEEDS_REQUIRED comes back', async () => {
    signInWith(PICKER);
    serve(inProgress());
    server.use(
      http.post(api('/pick-tasks/pt-1/lines/pl-1/pick'), () =>
        problem(422, 'PICK_QUANTITY_EXCEEDS_REQUIRED', { data: { maxBase: 40 } }),
      ),
    );
    await renderRoute('/pick-tasks/pt-1');
    await screen.findByRole('textbox', { name: 'Picked quantity for Cola 250 ml' });

    await userEvent.type(quantityInput('Cola 250 ml'), '48');
    await userEvent.click(screen.getByRole('button', { name: 'Record Cola 250 ml' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'At most 40 can be picked for this line.',
    );
  });

  it('explains PICK_TASK_INVALID_TRANSITION when starting a task someone else started', async () => {
    signInWith(PICKER);
    serve(pickTask());
    server.use(
      http.post(api('/pick-tasks/pt-1/start'), () =>
        problem(409, 'PICK_TASK_INVALID_TRANSITION', { data: { currentStatus: 'IN_PROGRESS' } }),
      ),
    );
    await renderRoute('/pick-tasks/pt-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Start picking' }));
    expect(
      await screen.findByText(
        'This pick task is no longer in a state where that can be done. Reload it.',
      ),
    ).toBeInTheDocument();
  });
});

describe('Pick task: complete and pack (FE-5.01)', () => {
  beforeEach(() => authSession.reset());

  it('highlights the lines without a quantity when PICK_LINES_INCOMPLETE comes back, then completes', async () => {
    signInWith(PICKER);
    const current = serve(
      inProgress({
        linesRecorded: 1,
        lines: [
          pickLine({ quantityPickedBase: 48 }),
          pickLine({
            id: 'pl-2',
            productId: 'prod-2',
            sku: 'WATER-1L',
            productName: 'Water 1 l',
            quantityToPickBase: 12,
          }),
        ],
      }),
    );
    const keys: (string | null)[] = [];
    let attempts = 0;
    server.use(
      http.post(api('/pick-tasks/pt-1/lines/pl-2/pick'), () => {
        current.task = inProgress({
          linesRecorded: 2,
          lines: [
            pickLine({ quantityPickedBase: 48 }),
            pickLine({
              id: 'pl-2',
              productId: 'prod-2',
              sku: 'WATER-1L',
              productName: 'Water 1 l',
              quantityToPickBase: 12,
              quantityPickedBase: 10,
              shortReason: 'OUT_OF_STOCK',
            }),
          ],
        });
        return HttpResponse.json(current.task.lines[1]);
      }),
      http.post(api('/pick-tasks/pt-1/complete'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        attempts += 1;
        if (attempts === 1) {
          return problem(422, 'PICK_LINES_INCOMPLETE', { data: { lineIds: ['pl-2'] } });
        }
        current.task = {
          ...current.task,
          status: 'COMPLETED',
          completedAt: '2026-12-15T11:20:00Z',
        };
        return HttpResponse.json({
          ...current.task,
          shortPicks: [{ discrepancyId: 'disc-1', productId: 'prod-2', quantityBase: 2 }],
        });
      }),
    );
    await renderRoute('/pick-tasks/pt-1');
    await screen.findByRole('textbox', { name: 'Picked quantity for Water 1 l' });
    expect(screen.getByText('1 line still has no recorded quantity.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Complete and pack' }));

    expect(
      await screen.findByText('Record a picked quantity for every line before you finish.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('1 line has no recorded quantity. They are marked below.'),
    ).toBeInTheDocument();
    const water = screen.getByRole('heading', { name: 'Water 1 l' }).closest('li');
    expect(water).toHaveAttribute('data-state', 'missing');
    expect(within(water as HTMLElement).getByText('No quantity')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cola 250 ml' }).closest('li')).toHaveAttribute(
      'data-state',
      'recorded',
    );
    expect(quantityInput('Water 1 l')).toHaveFocus();

    // Record the missing line short, then complete.
    await userEvent.type(quantityInput('Water 1 l'), '10');
    await userEvent.selectOptions(
      screen.getByLabelText('Why less was picked (Water 1 l)'),
      'Out of stock',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Record Water 1 l' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Water 1 l' }).closest('li')).toHaveAttribute(
        'data-state',
        'recorded',
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Complete and pack' }));

    expect(await screen.findByRole('heading', { name: 'Short picks' })).toBeInTheDocument();
    expect(screen.getByText('2 PCS short')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete and pack' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Picked quantity/ })).not.toBeInTheDocument();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    // A definite refusal is not a replay: the second attempt has a new key.
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('does not complete while a line has unrecorded changes', async () => {
    signInWith(PICKER);
    serve(
      inProgress({ lines: [pickLine({ quantityPickedBase: 48 })], lineCount: 1, linesRecorded: 1 }),
    );
    await renderRoute('/pick-tasks/pt-1');
    await screen.findByRole('textbox', { name: 'Picked quantity for Cola 250 ml' });
    expect(screen.getByRole('button', { name: 'Complete and pack' })).toBeEnabled();

    await userEvent.clear(quantityInput('Cola 250 ml'));
    await userEvent.type(quantityInput('Cola 250 ml'), '47');

    expect(screen.getByRole('button', { name: 'Complete and pack' })).toBeDisabled();
    expect(
      screen.getByText('1 line has changes that are not recorded. Record them first.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Not recorded yet')).toBeInTheDocument();
  });

  it('explains PICK_NOTHING_PICKED and points to cancelling the order', async () => {
    signInWith([...PICKER, 'orders.read']);
    serve(
      inProgress({
        lines: [pickLine({ quantityPickedBase: 0, shortReason: 'NOT_FOUND' })],
        lineCount: 1,
        linesRecorded: 1,
      }),
    );
    server.use(
      http.post(api('/pick-tasks/pt-1/complete'), () => problem(422, 'PICK_NOTHING_PICKED')),
    );
    await renderRoute('/pick-tasks/pt-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Complete and pack' }));

    expect(
      await screen.findByText(/Every line was picked as zero, so there is nothing to pack\./),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open SO-000123 to cancel it' })).toHaveAttribute(
      'href',
      '/orders/ord-1',
    );
  });
});

describe('Pick task: states and permissions (FE-5.01, FE-5.02)', () => {
  beforeEach(() => authSession.reset());

  it('shows a cancelled task with the time its goods were put away', async () => {
    signInWith(PICKER);
    serve(
      pickTask({
        status: 'CANCELLED',
        assigneeId: 'me',
        putAwayAt: '2026-12-15T11:20:00Z',
        lines: [pickLine({ quantityPickedBase: 48 })],
      }),
    );
    await renderRoute('/pick-tasks/pt-1');

    const alert = await screen.findByText('This task was cancelled');
    expect(alert.closest('[role="status"]')).toHaveTextContent(
      /What had been picked went back on the shelf \(put-away\) at .*2026/,
    );
    expect(screen.queryByRole('button', { name: 'Start picking' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete and pack' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Picked quantity/ })).not.toBeInTheDocument();
  });

  it('says no put-away was needed when nothing had been picked', async () => {
    signInWith(PICKER);
    serve(pickTask({ status: 'CANCELLED', putAwayAt: null }));
    await renderRoute('/pick-tasks/pt-1');
    expect(
      await screen.findByText(
        'The order was cancelled before anything was picked, so no put-away was needed.',
      ),
    ).toBeInTheDocument();
  });

  it('lists the short lines of a packed task', async () => {
    signInWith(PICKER);
    serve(
      pickTask({
        status: 'COMPLETED',
        lines: [
          pickLine({ quantityPickedBase: 40, shortReason: 'DAMAGED' }),
          pickLine({
            id: 'pl-2',
            productId: 'prod-2',
            sku: 'WATER-1L',
            productName: 'Water 1 l',
            quantityToPickBase: 12,
            quantityPickedBase: 12,
          }),
        ],
      }),
    );
    await renderRoute('/pick-tasks/pt-1');

    const summary = (await screen.findByRole('heading', { name: 'Short picks' })).closest(
      'div[class*="rounded"]',
    );
    expect(within(summary as HTMLElement).getByText('Cola 250 ml')).toBeInTheDocument();
    expect(within(summary as HTMLElement).getByText('8 PCS short')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Picked quantity/ })).not.toBeInTheDocument();
  });

  it('offers Assign only with picking.assign', async () => {
    signInWith(PICKER);
    serve(pickTask());
    const first = await renderRoute('/pick-tasks/pt-1');
    await screen.findByRole('button', { name: 'Start picking' });
    expect(screen.queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument();
    first.unmount();

    authSession.reset();
    signInWith([...PICKER, 'picking.assign', 'users.read']);
    server.use(http.get(api('/users'), () => HttpResponse.json({ items: [], nextCursor: null })));
    await renderRoute('/pick-tasks/pt-1');
    expect(await screen.findByRole('button', { name: 'Assign' })).toBeInTheDocument();
  });

  it('needs picking.perform', async () => {
    signInWith(['picking.assign']);
    await renderRoute('/pick-tasks/pt-1');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});
