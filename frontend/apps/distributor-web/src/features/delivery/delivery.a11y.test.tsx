import 'fake-indexeddb/auto';
import { authSession } from '@distributor/api-client';
import { api } from '@distributor/api-client/testing';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { violations } from '../../../test/axe';
import { dispatchedTrip } from '../../../test/delivery-fixtures';
import { signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { createDexieStore } from './offline/dexie-store';
import {
  createDeliveryRuntime,
  getDeliveryRuntime,
  installDeliveryRuntime,
  resetDeliveryRuntime,
} from './offline/runtime';
import { deleteTestDatabase } from './offline/test-helpers';

/** FE-9.01: the driver's PWA, online and offline, with its dialogs. */
const DRIVER = ['deliveries.perform', 'trips.read', 'payments.collect', 'returns.request'];
let dbName = '';
let counter = 0;
let onLine: MockInstance<() => boolean>;

beforeEach(() => {
  counter += 1;
  dbName = `delivery-a11y-${counter}-${Math.random().toString(36).slice(2)}`;
  installDeliveryRuntime(createDeliveryRuntime({ store: createDexieStore(dbName) }));
  authSession.reset();
  onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
});
afterEach(async () => {
  cleanup();
  onlineManager.setOnline(true);
  resetDeliveryRuntime();
  await deleteTestDatabase(dbName);
});

const serveTrip = () =>
  server.use(
    http.get(api('/delivery-trips'), () =>
      HttpResponse.json({
        items: [{ ...dispatchedTrip(), deliveries: undefined }],
        nextCursor: null,
      }),
    ),
    http.get(api('/delivery-trips/trip-1'), () => HttpResponse.json(dispatchedTrip())),
  );

describe('Accessibility (axe) of the delivery app', () => {
  it('my trip, titled and with landmarks, and the skip link first', async () => {
    signInWith(DRIVER);
    serveTrip();
    await renderRoute('/delivery');
    await screen.findByText('Rahman General Store');
    expect(await violations()).toEqual([]);
    expect(document.title).toBe('My trip | My deliveries');
    await userEvent.tab();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveFocus();
  });

  it('a stop and the "could not deliver" dialog', async () => {
    signInWith(DRIVER);
    await getDeliveryRuntime().store.putTrips([dispatchedTrip()]);
    onLine.mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await renderRoute('/delivery/stops/del-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Could not deliver' }));
    await screen.findByRole('dialog', { name: 'Could not deliver' });
    expect(await violations()).toEqual([]);
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Could not deliver' })).toHaveFocus(),
    );
  });

  it('offline: the saved trip with the offline indicator', async () => {
    signInWith(DRIVER);
    await getDeliveryRuntime().store.putTrips([dispatchedTrip()]);
    onLine.mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await renderRoute('/delivery');
    await screen.findByText('Rahman General Store');
    expect(await screen.findByText('Offline')).toBeInTheDocument();
    expect(await violations()).toEqual([]);
  });

  it('no saved trip and no network: an explanation, not a blank screen', async () => {
    signInWith(DRIVER);
    onLine.mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await renderRoute('/delivery');
    await screen.findByText('No saved trip on this phone');
    expect(await violations()).toEqual([]);
  });

  it('permission denied without deliveries.perform', async () => {
    signInWith(['trips.read']);
    await renderRoute('/delivery');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
    expect(await violations()).toEqual([]);
  });
});
