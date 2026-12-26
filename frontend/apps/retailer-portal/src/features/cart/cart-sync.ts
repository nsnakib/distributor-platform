import {
  ApiError,
  getGetPortalCartQueryKey,
  getPortalCart,
  ifMatch,
  replacePortalCart,
  tenantQueryKey,
  type PortalCart,
  type PortalCartItemInput,
} from '@distributor/api-client';
import type { QueryClient } from '@tanstack/react-query';

export interface CartSyncState {
  /** What the person asked for and the server has not confirmed yet (quantity 0 = remove). */
  pending: ReadonlyMap<string, number>;
  saving: boolean;
  error: unknown;
}

type Requested = Map<string, { productId: string; unitId: string; quantity: number }>;

export const lineKey = (productId: string, unitId: string): string => `${productId}:${unitId}`;

/** The items of a cart as the replace endpoint wants them (unavailable lines stay until removed). */
export const itemsOf = (cart: PortalCart): PortalCartItemInput[] => [
  ...cart.lines.map(({ productId, unitId, quantity }) => ({ productId, unitId, quantity })),
  ...cart.unavailable.map(({ productId, unitId, quantity }) => ({ productId, unitId, quantity })),
];

export const isVersionConflict = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'CART_VERSION_CONFLICT';

/**
 * Writes to the server-side cart (FE-8.02). The cart is versioned: every write carries the
 * version it was based on (`If-Match`). Taps are coalesced and sent one write at a time. When the
 * server answers `412 CART_VERSION_CONFLICT` the cart is fetched again and the same change is
 * applied to it once more; a second conflict is shown to the person instead of looping.
 */
export class CartSync {
  private requested: Requested = new Map();
  private running = false;
  private listeners = new Set<() => void>();
  private state: CartSyncState = { pending: new Map(), saving: false, error: null };

  constructor(private readonly queryClient: QueryClient) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): CartSyncState => this.state;

  private publish(patch: Partial<CartSyncState> = {}): void {
    this.state = {
      pending: new Map([...this.requested].map(([key, item]) => [key, item.quantity])),
      saving: this.running,
      error: this.state.error,
      ...patch,
    };
    this.listeners.forEach((listener) => listener());
  }

  dismissError(): void {
    this.publish({ error: null });
  }

  /** Ask for `quantity` of a product in a unit (0 removes the line). */
  setQuantity(productId: string, unitId: string, quantity: number): void {
    this.requested.set(lineKey(productId, unitId), { productId, unitId, quantity });
    this.publish({ error: null });
    void this.run();
  }

  private cartKey() {
    return tenantQueryKey(getGetPortalCartQueryKey());
  }

  private fetchCart(fresh: boolean): Promise<PortalCart> {
    return this.queryClient
      .fetchQuery({
        queryKey: this.cartKey(),
        queryFn: ({ signal }) => getPortalCart({ signal }),
        staleTime: fresh ? 0 : Number.POSITIVE_INFINITY,
      })
      .then((response) => response.data);
  }

  private async write(batch: Requested, retried: boolean): Promise<void> {
    const cart = await this.fetchCart(retried);
    const items = new Map(
      itemsOf(cart).map((item) => [lineKey(item.productId, item.unitId), item]),
    );
    for (const [key, item] of batch) {
      if (item.quantity > 0) items.set(key, item);
      else items.delete(key);
    }
    try {
      const response = await replacePortalCart(
        { items: [...items.values()] },
        { 'If-Match': ifMatch(cart.version) },
      );
      this.queryClient.setQueryData(this.cartKey(), response);
    } catch (error) {
      if (isVersionConflict(error) && !retried) return this.write(batch, true);
      throw error;
    }
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.publish();
    try {
      while (this.requested.size > 0) {
        const batch = new Map(this.requested);
        try {
          await this.write(batch, false);
          for (const [key, item] of batch) {
            if (this.requested.get(key) === item) this.requested.delete(key);
          }
        } catch (error) {
          for (const [key, item] of batch) {
            if (this.requested.get(key) === item) this.requested.delete(key);
          }
          this.state = { ...this.state, error };
          // The cart on screen may be stale (that is what a conflict means): show the server's.
          await this.queryClient
            .invalidateQueries({ queryKey: this.cartKey() })
            .catch(() => undefined);
        }
        this.publish();
      }
    } finally {
      this.running = false;
      this.publish();
    }
  }
}

const syncs = new WeakMap<QueryClient, CartSync>();

export const cartSyncFor = (queryClient: QueryClient): CartSync => {
  let sync = syncs.get(queryClient);
  if (!sync) {
    sync = new CartSync(queryClient);
    syncs.set(queryClient, sync);
  }
  return sync;
};
