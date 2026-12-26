import { useGetPortalCart } from '@distributor/api-client';
import { useFormatters } from '@distributor/ui/i18n';
import { ClipboardList, Store, ShoppingCart, UserRound, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

interface Item {
  to: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
}

/** Four tabs within thumb reach; the cart shows how many items it holds. */
export function BottomNav() {
  const { t } = useTranslation();
  const { number } = useFormatters();
  const cart = useGetPortalCart({ query: { select: (response) => response.data.itemCount } });
  const count = cart.data ?? 0;
  const items: Item[] = [
    { to: '/catalogue', label: t('portal.nav.catalogue'), icon: Store },
    { to: '/cart', label: t('portal.nav.cart'), icon: ShoppingCart, badge: count },
    { to: '/orders', label: t('portal.nav.orders'), icon: ClipboardList },
    { to: '/account', label: t('portal.nav.account'), icon: UserRound },
  ];
  return (
    <nav
      aria-label={t('portal.nav.label')}
      className="fixed inset-x-0 bottom-0 z-20 border-t bg-background pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {items.map(({ to, label, icon: Icon, badge }) => (
          <li key={to}>
            <NavLink
              to={to}
              aria-label={
                badge ? `${label}: ${t('portal.nav.cartCount', { count: badge })}` : undefined
              }
              className={({ isActive }) =>
                `relative flex min-h-16 flex-col items-center justify-center gap-0.5 px-1 text-xs font-medium ${
                  isActive ? 'text-primary' : 'text-muted-foreground'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="relative">
                    <Icon className="size-6" aria-hidden="true" strokeWidth={isActive ? 2.5 : 2} />
                    {badge ? (
                      <span
                        data-testid="cart-badge"
                        className="absolute -end-2.5 -top-1.5 flex min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] leading-5 font-semibold text-primary-foreground"
                      >
                        <span aria-hidden="true">{badge > 99 ? '99+' : number(badge)}</span>
                        <span className="sr-only">
                          {t('portal.nav.cartCount', { count: badge })}
                        </span>
                      </span>
                    ) : null}
                  </span>
                  <span className={isActive ? 'border-b-2 border-primary' : ''}>{label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
