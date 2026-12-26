import { authSession } from '@distributor/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startSession } from './start-session';

describe('startSession', () => {
  afterEach(() => vi.restoreAllMocks());

  it('restores the session right away when online', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const restore = vi.spyOn(authSession, 'restore').mockResolvedValue(true);
    startSession();
    expect(restore).toHaveBeenCalledOnce();
  });

  it('waits for the connection instead of treating an offline phone as signed out', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const restore = vi.spyOn(authSession, 'restore').mockResolvedValue(true);
    startSession();
    expect(restore).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('online'));
    expect(restore).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event('online'));
    expect(restore).toHaveBeenCalledOnce();
  });
});
