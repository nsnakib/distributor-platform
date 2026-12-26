import type { TripCheckIn } from '@distributor/api-client';
import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { signInWith } from '../../../test/fixtures';
import { money } from '../../../test/order-fixtures';
import { renderRoute } from '../../../test/render';
import { checkInSheet, expectedRow, ret, returnLine } from '../../../test/return-fixtures';
import { server } from '../../../test/setup';

const MANAGER = ['trips.manage', 'trips.read', 'orders.read'];

const serveSheet = (sheet: TripCheckIn = checkInSheet()) => {
  const current = { sheet };
  server.use(
    http.get(api('/delivery-trips/trip-1/check-in-sheet'), () => HttpResponse.json(current.sheet)),
  );
  return current;
};

const row = (name: string) =>
  screen.getByRole('cell', { name: new RegExp(name) }).closest<HTMLElement>('tr')!;

describe('Trip check-in (FE-6.03)', () => {
  beforeEach(() => authSession.reset());

  it('starts with empty counts, shows the causes, and the variance moves with the count', async () => {
    signInWith(MANAGER);
    serveSheet();
    await renderRoute('/delivery-trips/trip-1/check-in');

    const colaBox = await screen.findByLabelText('Counted quantity of Cola 250 ml');
    const cola = row('Cola 250 ml');
    expect(colaBox).toHaveValue('');
    expect(within(cola).getByText('Short')).toBeInTheDocument();
    expect(within(cola).getByText('Refused')).toBeInTheDocument();
    expect(within(row('Water 1 l')).getByText('Damaged')).toBeInTheDocument();

    await userEvent.type(colaBox, '20');
    expect(within(cola).getByText('-4')).toBeInTheDocument();
    expect(within(cola).getByText('short')).toBeInTheDocument();
    expect(cola.querySelector('[data-variance="short"]')).not.toBeNull();

    await userEvent.clear(colaBox);
    await userEvent.type(colaBox, '30');
    expect(within(cola).getByText('+6')).toBeInTheDocument();
    expect(cola.querySelector('[data-variance="over"]')).not.toBeNull();

    // The shortcut fills in the expectation, which then matches.
    await userEvent.click(
      within(cola).getByRole('button', { name: 'Matches expected: Cola 250 ml' }),
    );
    expect(colaBox).toHaveValue('24');
    expect(cola.querySelector('[data-variance="match"]')).not.toBeNull();
    expect(screen.getByText(/1 product differs|0 products differ/)).toBeInTheDocument();
  });

  it('highlights what is missing without sending anything when the form is incomplete', async () => {
    signInWith(MANAGER);
    serveSheet();
    const posted: unknown[] = [];
    server.use(
      http.post(api('/delivery-trips/trip-1/check-in'), async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json(checkInSheet({ status: 'CLOSED' }));
      }),
    );
    await renderRoute('/delivery-trips/trip-1/check-in');

    await userEvent.type(await screen.findByLabelText('Counted quantity of Cola 250 ml'), '24');
    await userEvent.click(screen.getByRole('button', { name: 'Review and check in' }));

    expect(await screen.findByText(/The highlighted items are missing/)).toBeInTheDocument();
    expect(row('Water 1 l')).toHaveAttribute('data-missing', 'true');
    expect(row('Cola 250 ml')).not.toHaveAttribute('data-missing');
    const card = screen.getByText('RET-000020').closest<HTMLElement>('li')!;
    expect(card).toHaveAttribute('data-missing', 'true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(posted).toHaveLength(0);

    // Counting the product clears its highlight.
    await userEvent.click(screen.getByRole('button', { name: 'Matches expected: Water 1 l' }));
    expect(row('Water 1 l')).not.toHaveAttribute('data-missing');
  });

  it('highlights the ids a TRIP_CHECK_IN_INCOMPLETE answer names', async () => {
    signInWith(MANAGER);
    serveSheet();
    server.use(
      http.post(api('/delivery-trips/trip-1/check-in'), () =>
        problem(422, 'TRIP_CHECK_IN_INCOMPLETE', {
          data: { missingProductIds: ['prod-2'], missingReturnIds: ['ret-v1'] },
        }),
      ),
    );
    await renderRoute('/delivery-trips/trip-1/check-in');

    await userEvent.click(
      await screen.findByRole('button', { name: 'Matches expected: Cola 250 ml' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Matches expected: Water 1 l' }));
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await userEvent.click(screen.getByRole('button', { name: 'Review and check in' }));
    const dialog = await screen.findByRole('dialog', { name: 'Check in TR-000045?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check in trip' }));

    await waitFor(() => expect(row('Water 1 l')).toHaveAttribute('data-missing', 'true'));
    expect(row('Cola 250 ml')).not.toHaveAttribute('data-missing');
    expect(screen.getByText('RET-000020').closest('li')).toHaveAttribute('data-missing', 'true');
    expect(
      screen.getByText('Count every product and decide every collected return before checking in.'),
    ).toBeInTheDocument();
  });

  it('summarises, confirms, and sends counts, decisions and conditions with one Idempotency-Key reused on retry', async () => {
    signInWith(MANAGER);
    serveSheet();
    const requests: { key: string | null; body: unknown }[] = [];
    server.use(
      http.post(api('/delivery-trips/trip-1/check-in'), async ({ request }) => {
        requests.push({
          key: request.headers.get('Idempotency-Key'),
          body: await request.json(),
        });
        if (requests.length === 1) return problem(503, 'SERVICE_UNAVAILABLE');
        return HttpResponse.json(
          checkInSheet({
            status: 'CLOSED',
            expected: [
              expectedRow({ countedBase: 20, varianceBase: -4 }),
              expectedRow({
                productId: 'prod-2',
                sku: 'WATER-1L',
                productName: 'Water 1 l',
                expectedBackBase: 6,
                countedBase: 6,
                varianceBase: 0,
              }),
            ],
            variances: [{ discrepancyId: 'disc-1', productId: 'prod-1', varianceBase: -4 }],
            returns: [
              ret({
                id: 'ret-v1',
                returnNo: 'RET-000020',
                status: 'RECEIVED',
                source: 'VISIT',
                creditNote: { documentNo: 'CN-000011', amount: money(30000) },
                lines: [returnLine({ id: 'rl-v1' })],
              }),
            ],
          }),
        );
      }),
    );
    await renderRoute('/delivery-trips/trip-1/check-in');

    await userEvent.type(await screen.findByLabelText('Counted quantity of Cola 250 ml'), '20');
    await userEvent.click(screen.getByRole('button', { name: 'Matches expected: Water 1 l' }));
    // The driver recorded the water as damaged; the manager flips the cola to damaged as well.
    const colaLine = screen.getByRole('group', { name: 'Condition of Cola 250 ml' });
    expect(within(colaLine).getByRole('button', { name: 'Good' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(within(colaLine).getByRole('button', { name: 'Damaged' }));
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(
      screen.getByText('1 product differs, 1 return approved, 0 rejected'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Review and check in' }));

    const dialog = await screen.findByRole('dialog', { name: 'Check in TR-000045?' });
    expect(
      within(dialog).getByText('1 product differs, 1 return approved, 0 rejected'),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check in trip' }));

    // The first attempt hit a server error: the dialog stays and the retry reuses the key.
    await within(dialog).findByRole('alert');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check in trip' }));

    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[0]?.key).toBeTruthy();
    expect(requests[1]?.key).toBe(requests[0]?.key);
    expect(requests[1]?.body).toEqual({
      lines: [
        { productId: 'prod-1', countedBase: 20 },
        { productId: 'prod-2', countedBase: 6 },
      ],
      returns: [
        {
          returnId: 'ret-v1',
          decision: 'APPROVE',
          lines: [
            { returnLineId: 'rl-v1', condition: 'DAMAGED' },
            { returnLineId: 'rl-v2', condition: 'DAMAGED' },
          ],
        },
      ],
    });

    // Result view: closed trip, the variance and the receipt with its credit note.
    expect(await screen.findByText('TR-000045 is closed')).toBeInTheDocument();
    const variances = screen.getByRole('heading', { name: 'Variances' }).closest('section, div')!;
    expect(within(variances.parentElement!).getByText('Cola 250 ml')).toBeInTheDocument();
    expect(screen.getByText('CN-000011')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review and check in' })).not.toBeInTheDocument();
  });

  it('uses a fresh Idempotency-Key after a definite refusal', async () => {
    signInWith(MANAGER);
    serveSheet(checkInSheet({ returns: [] }));
    const keys: (string | null)[] = [];
    server.use(
      http.post(api('/delivery-trips/trip-1/check-in'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        return problem(409, 'TRIP_INVALID_TRANSITION');
      }),
    );
    await renderRoute('/delivery-trips/trip-1/check-in');

    await userEvent.click(
      await screen.findByRole('button', { name: 'Matches expected: Cola 250 ml' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Matches expected: Water 1 l' }));
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await userEvent.click(screen.getByRole('button', { name: 'Review and check in' }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Check in trip' }));
      await waitFor(() => expect(keys).toHaveLength(attempt + 1));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }
    expect(keys[0]).not.toBe(keys[1]);
  });

  it('is read only once the trip is closed, with the recorded counts and variances', async () => {
    signInWith(MANAGER);
    serveSheet(
      checkInSheet({
        status: 'CLOSED',
        expected: [
          expectedRow({ countedBase: 20, varianceBase: -4 }),
          expectedRow({
            productId: 'prod-2',
            sku: 'WATER-1L',
            productName: 'Water 1 l',
            expectedBackBase: 6,
            countedBase: 6,
            varianceBase: 0,
          }),
        ],
        returns: [
          ret({
            id: 'ret-v1',
            returnNo: 'RET-000020',
            status: 'RECEIVED',
            creditNote: { documentNo: 'CN-000011', amount: money(30000) },
          }),
          ret({ id: 'ret-v2', returnNo: 'RET-000021', status: 'REJECTED' }),
        ],
      }),
    );
    await renderRoute('/delivery-trips/trip-1/check-in');

    await screen.findByRole('heading', { name: 'Check in TR-000045' });
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Matches expected/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review and check in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    const cola = row('Cola 250 ml');
    expect(within(cola).getAllByRole('cell')[2]).toHaveTextContent('20');
    expect(within(cola).getByText('-4')).toBeInTheDocument();
    expect(within(row('Water 1 l')).getByText('matches')).toBeInTheDocument();
    expect(screen.getByText('CN-000011')).toBeInTheDocument();
    expect(screen.getByText(/Rejected. The goods go back to the retailer/)).toBeInTheDocument();
  });

  it('says the trip is not back yet while it is on the road', async () => {
    signInWith(MANAGER);
    serveSheet(checkInSheet({ status: 'DISPATCHED' }));
    await renderRoute('/delivery-trips/trip-1/check-in');
    expect(await screen.findByText(/has not marked this trip as back yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review and check in' })).not.toBeInTheDocument();
  });

  it('needs trips.manage', async () => {
    signInWith(['trips.read']);
    await renderRoute('/delivery-trips/trip-1/check-in');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});
