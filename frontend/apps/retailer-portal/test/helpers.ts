import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse, type HttpHandler, type JsonBodyType } from 'msw';
import { expect, vi, type Mock } from 'vitest';
import { server } from './setup';

export { api, problem };

/** Register handlers for this test (they win over the shared defaults). */
export const use = (...handlers: HttpHandler[]) => server.use(...handlers);

/** A GET handler returning JSON; `spy` sees every request (query string included). */
export const get = (
  path: string,
  body: JsonBodyType | (() => JsonBodyType),
  spy: Mock<(params: URLSearchParams, request: Request) => void> = vi.fn(),
) =>
  http.get(api(path), ({ request }) => {
    spy(new URL(request.url).searchParams, request);
    return HttpResponse.json(typeof body === 'function' ? (body as () => JsonBodyType)() : body);
  });

/** A POST/PUT handler recording the JSON body and headers. */
export const send = (
  method: 'post' | 'put',
  path: string,
  respond: (body: unknown, request: Request) => Response | Promise<Response>,
  spy = vi.fn(),
) =>
  http[method](api(path), async ({ request }) => {
    const body: unknown = await request
      .clone()
      .json()
      .catch(() => undefined);
    spy(body, request);
    return respond(body, request);
  });

export const json = (body: JsonBodyType, status = 200, headers: Record<string, string> = {}) =>
  HttpResponse.json(body, { status, headers });

/** Wait for a heading by name (screens load lazily, so the first query is async). */
export const heading = (name: string | RegExp) => screen.findByRole('heading', { name });

export const waitForCalls = (spy: ReturnType<typeof vi.fn>, count = 1) =>
  waitFor(() => expect(spy.mock.calls.length).toBeGreaterThanOrEqual(count));
