import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useRouteAnnouncer } from './use-route-announcer';

function Frame({ pathname, heading }: { pathname: string; heading: string | null }) {
  const ref = useRef<HTMLElement>(null);
  useRouteAnnouncer({ pathname, mainRef: ref, appName: 'Shop' });
  return (
    <>
      <button type="button">before</button>
      <main ref={ref} tabIndex={-1}>
        {heading ? <h1>{heading}</h1> : null}
      </main>
    </>
  );
}

afterEach(() => {
  document.title = '';
});

describe('route announcer (FE-9.01)', () => {
  it('sets the title from the heading and keeps focus on the first load', () => {
    render(<Frame pathname="/orders" heading="Your orders" />);
    expect(document.title).toBe('Your orders | Shop');
    expect(document.activeElement).toBe(document.body);
  });

  it('moves focus to main and updates the title when the path changes', () => {
    const view = render(<Frame pathname="/orders" heading="Your orders" />);
    view.rerender(<Frame pathname="/cart" heading="Your cart" />);
    expect(document.title).toBe('Your cart | Shop');
    expect(document.activeElement).toBe(view.container.querySelector('main'));
  });

  it('leaves focus alone when the new screen focused its own field', () => {
    function WithField({ pathname }: { pathname: string }) {
      const ref = useRef<HTMLElement>(null);
      useRouteAnnouncer({ pathname, mainRef: ref, appName: 'Shop' });
      return (
        <main ref={ref} tabIndex={-1}>
          <h1>Code</h1>
          {/* eslint-disable-next-line jsx-a11y/no-autofocus -- the test needs a page that moves focus itself */}
          <input aria-label="code" autoFocus={pathname === '/verify'} />
        </main>
      );
    }
    const view = render(<WithField pathname="/login" />);
    view.rerender(<WithField pathname="/verify" />);
    const input = view.container.querySelector('input');
    input?.focus();
    view.rerender(<WithField pathname="/verify2" />);
    expect(document.activeElement).toBe(input);
  });

  it('waits for a lazily rendered heading, falling back to the app name meanwhile', async () => {
    const view = render(<Frame pathname="/a" heading={null} />);
    expect(document.title).toBe('Shop');
    view.rerender(<Frame pathname="/a" heading="Late page" />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.title).toBe('Late page | Shop');
  });
});
