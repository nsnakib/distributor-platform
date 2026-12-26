import { lazy, type ComponentType } from 'react';
import { Route, Routes } from 'react-router';
import { RedirectIfAuthenticated, RequireAuth } from './auth/require-auth';
import { GuestLayout } from './layout/guest-layout';

/** Route-level code splitting: every screen (and the signed-in frame) is its own chunk. */
const page = <M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M & string) =>
  lazy(async () => ({ default: (await load())[name] as ComponentType }));

const AuthedLayout = page(() => import('./layout/authed-layout'), 'AuthedLayout');
const LoginPage = page(() => import('./features/auth/login-page'), 'LoginPage');
const VerifyPage = page(() => import('./features/auth/verify-page'), 'VerifyPage');
const HealthPage = page(() => import('./features/system/health-page'), 'HealthPage');
const NotFoundPage = page(() => import('./features/system/not-found-page'), 'NotFoundPage');
const HomePage = page(() => import('./features/home/home-page'), 'HomePage');
const CataloguePage = page(() => import('./features/catalogue/catalogue-page'), 'CataloguePage');
const CartPage = page(() => import('./features/cart/cart-page'), 'CartPage');
const CheckoutPage = page(() => import('./features/checkout/checkout-page'), 'CheckoutPage');
const OrderPlacedPage = page(
  () => import('./features/checkout/order-placed-page'),
  'OrderPlacedPage',
);
const OrdersPage = page(() => import('./features/orders/orders-page'), 'OrdersPage');
const OrderDetailPage = page(
  () => import('./features/orders/order-detail-page'),
  'OrderDetailPage',
);
const InvoicesPage = page(() => import('./features/orders/invoices-page'), 'InvoicesPage');
const AccountPage = page(() => import('./features/account/account-page'), 'AccountPage');
const StatementPage = page(() => import('./features/account/statement-page'), 'StatementPage');
const PaymentsPage = page(() => import('./features/payments/payments-page'), 'PaymentsPage');
const NewPaymentPage = page(() => import('./features/payments/new-payment-page'), 'NewPaymentPage');
const ReturnsPage = page(() => import('./features/returns/returns-page'), 'ReturnsPage');
const NewReturnPage = page(() => import('./features/returns/new-return-page'), 'NewReturnPage');
const NotificationsPage = page(
  () => import('./features/notifications/notifications-page'),
  'NotificationsPage',
);

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<GuestLayout />}>
        <Route element={<RedirectIfAuthenticated />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="login/verify" element={<VerifyPage />} />
        </Route>
        <Route path="health" element={<HealthPage />} />
      </Route>
      <Route element={<RequireAuth />}>
        <Route element={<AuthedLayout />}>
          <Route index element={<HomePage />} />
          <Route path="catalogue" element={<CataloguePage />} />
          <Route path="cart" element={<CartPage />} />
          <Route path="checkout" element={<CheckoutPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="orders/:id" element={<OrderDetailPage />} />
          <Route path="orders/:id/placed" element={<OrderPlacedPage />} />
          <Route path="invoices" element={<InvoicesPage />} />
          <Route path="account" element={<AccountPage />} />
          <Route path="account/statement" element={<StatementPage />} />
          <Route path="payments" element={<PaymentsPage />} />
          <Route path="payments/new" element={<NewPaymentPage />} />
          <Route path="returns" element={<ReturnsPage />} />
          <Route path="returns/new" element={<NewReturnPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
