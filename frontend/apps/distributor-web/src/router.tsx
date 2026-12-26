import { PageSkeleton } from '@distributor/ui';
import type { ComponentType } from 'react';
import type { RouteObject } from 'react-router';
import { RequirePermission } from './auth/permissions';
import { RedirectIfAuthenticated, RequireAuth } from './auth/require-auth';
import { AppShell } from './layout/app-shell';
import { AuthLayout } from './layout/auth-layout';
import { RouteError } from './layout/route-error';

/** Lazy route helper: each screen is its own chunk (FE-0.04). */
const page =
  <M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M & string) =>
  async () => {
    const module = await load();
    return { Component: module[name] as ComponentType };
  };

const guarded = (permission: string, Component: ComponentType) =>
  function Guarded() {
    return (
      <RequirePermission permission={permission}>
        <Component />
      </RequirePermission>
    );
  };

const guardedPage =
  <M extends Record<string, unknown>>(
    load: () => Promise<M>,
    name: keyof M & string,
    permission: string,
  ) =>
  async () => {
    const module = await load();
    return { Component: guarded(permission, module[name] as ComponentType) };
  };

export const routes: RouteObject[] = [
  {
    errorElement: <RouteError />,
    HydrateFallback: () => (
      <div className="mx-auto max-w-md p-6">
        <PageSkeleton rows={3} />
      </div>
    ),
    children: [
      {
        element: <AuthLayout />,
        children: [
          {
            element: <RedirectIfAuthenticated />,
            children: [
              {
                path: 'login',
                lazy: page(() => import('./features/auth/login-page'), 'LoginPage'),
              },
              {
                path: 'login/phone',
                lazy: page(() => import('./features/auth/login-page'), 'PhoneLoginPage'),
              },
              {
                path: 'login/phone/verify',
                lazy: page(() => import('./features/auth/phone-verify-page'), 'PhoneVerifyPage'),
              },
              {
                path: 'forgot-password',
                lazy: page(
                  () => import('./features/auth/forgot-password-page'),
                  'ForgotPasswordPage',
                ),
              },
            ],
          },
          {
            path: 'reset-password',
            lazy: page(() => import('./features/auth/reset-password-page'), 'ResetPasswordPage'),
          },
          {
            path: 'invite',
            lazy: page(
              () => import('./features/auth/accept-invitation-page'),
              'AcceptInvitationPage',
            ),
          },
        ],
      },
      {
        path: 'health',
        lazy: page(() => import('./features/system/health-page'), 'HealthPage'),
      },
      {
        // The driver's offline-capable app: its own gate (an offline start opens from storage).
        path: 'delivery',
        lazy: page(() => import('./features/delivery/delivery-gate'), 'DeliveryGate'),
        children: [
          {
            lazy: guardedPage(
              () => import('./features/delivery/delivery-layout'),
              'DeliveryLayout',
              'deliveries.perform',
            ),
            children: [
              {
                index: true,
                lazy: page(() => import('./features/delivery/my-trip-page'), 'MyTripPage'),
              },
              {
                path: 'stops/:id',
                lazy: page(() => import('./features/delivery/stop-page'), 'StopPage'),
              },
            ],
          },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              { index: true, lazy: page(() => import('./features/home/home-page'), 'HomePage') },
              {
                path: 'account',
                lazy: page(() => import('./features/account/account-page'), 'AccountPage'),
              },
              {
                path: 'master/categories',
                lazy: guardedPage(
                  () => import('./features/master/categories-page'),
                  'CategoriesPage',
                  'catalogue.read',
                ),
              },
              {
                path: 'master/products',
                lazy: guardedPage(
                  () => import('./features/master/products-page'),
                  'ProductsPage',
                  'catalogue.read',
                ),
              },
              {
                path: 'master/products/new',
                lazy: guardedPage(
                  () => import('./features/master/product-detail-page'),
                  'ProductCreatePage',
                  'catalogue.manage',
                ),
              },
              {
                path: 'master/products/:id',
                lazy: guardedPage(
                  () => import('./features/master/product-detail-page'),
                  'ProductDetailPage',
                  'catalogue.read',
                ),
              },
              {
                path: 'master/warehouses',
                lazy: guardedPage(
                  () => import('./features/master/warehouses-page'),
                  'WarehousesPage',
                  'warehouses.read',
                ),
              },
              {
                path: 'master/routes',
                lazy: guardedPage(
                  () => import('./features/master/routes-page'),
                  'RoutesPage',
                  'routes.read',
                ),
              },
              {
                path: 'master/routes/new',
                lazy: guardedPage(
                  () => import('./features/master/route-detail-page'),
                  'RouteCreatePage',
                  'routes.manage',
                ),
              },
              {
                path: 'master/routes/:id',
                lazy: guardedPage(
                  () => import('./features/master/route-detail-page'),
                  'RouteDetailPage',
                  'routes.read',
                ),
              },
              {
                path: 'master/retailers',
                lazy: guardedPage(
                  () => import('./features/master/retailers-page'),
                  'RetailersPage',
                  'retailers.read',
                ),
              },
              {
                path: 'master/retailers/new',
                lazy: guardedPage(
                  () => import('./features/master/retailer-detail-page'),
                  'RetailerCreatePage',
                  'retailers.manage',
                ),
              },
              {
                path: 'master/retailers/:id',
                lazy: guardedPage(
                  () => import('./features/master/retailer-detail-page'),
                  'RetailerDetailPage',
                  'retailers.read',
                ),
              },
              {
                path: 'master/price-lists',
                lazy: guardedPage(
                  () => import('./features/master/price-lists-page'),
                  'PriceListsPage',
                  'pricing.read',
                ),
              },
              {
                path: 'master/price-lists/:id',
                lazy: guardedPage(
                  () => import('./features/master/price-list-editor-page'),
                  'PriceListEditorPage',
                  'pricing.read',
                ),
              },
              {
                path: 'master/discount-rules',
                lazy: guardedPage(
                  () => import('./features/master/discount-rules-page'),
                  'DiscountRulesPage',
                  'pricing.read',
                ),
              },
              {
                path: 'master/discount-rules/new',
                lazy: guardedPage(
                  () => import('./features/master/discount-rule-editor-page'),
                  'DiscountRuleCreatePage',
                  'pricing.manage',
                ),
              },
              {
                path: 'master/discount-rules/:id',
                lazy: guardedPage(
                  () => import('./features/master/discount-rule-editor-page'),
                  'DiscountRuleDetailPage',
                  'pricing.read',
                ),
              },
              {
                path: 'master/imports',
                lazy: guardedPage(
                  () => import('./features/master/imports-page'),
                  'ImportsPage',
                  'imports.catalogue',
                ),
              },
              {
                path: 'master/imports/:id',
                lazy: guardedPage(
                  () => import('./features/master/import-detail-page'),
                  'ImportDetailPage',
                  'imports.catalogue',
                ),
              },
              {
                path: 'stock',
                lazy: guardedPage(
                  () => import('./features/stock/overview-page'),
                  'StockOverviewPage',
                  'stock.read',
                ),
              },
              {
                path: 'stock/movements',
                lazy: guardedPage(
                  () => import('./features/stock/movements-page'),
                  'StockMovementsPage',
                  'stock.read',
                ),
              },
              {
                path: 'stock/receipts/new',
                lazy: guardedPage(
                  () => import('./features/stock/receipt-page'),
                  'StockReceiptPage',
                  'stock.receive',
                ),
              },
              {
                path: 'stock/adjustments',
                lazy: guardedPage(
                  () => import('./features/stock/adjustments-page'),
                  'StockAdjustmentsPage',
                  'stock.read',
                ),
              },
              {
                path: 'stock/counts',
                lazy: guardedPage(
                  () => import('./features/stock/counts-page'),
                  'StockCountsPage',
                  'stock.read',
                ),
              },
              {
                path: 'stock/counts/:id',
                lazy: guardedPage(
                  () => import('./features/stock/count-detail-page'),
                  'StockCountDetailPage',
                  'stock.read',
                ),
              },
              {
                path: 'stock/opening-import',
                lazy: guardedPage(
                  () => import('./features/stock/opening-stock-page'),
                  'OpeningStockImportPage',
                  'imports.opening-stock',
                ),
              },
              {
                path: 'settings/general',
                lazy: guardedPage(
                  () => import('./features/settings/settings-pages'),
                  'GeneralSettingsPage',
                  'settings.read',
                ),
              },
              {
                path: 'settings/ordering',
                lazy: guardedPage(
                  () => import('./features/settings/settings-pages'),
                  'OrderingSettingsPage',
                  'settings.read',
                ),
              },
              {
                path: 'settings/portal',
                lazy: guardedPage(
                  () => import('./features/settings/settings-pages'),
                  'PortalSettingsPage',
                  'settings.read',
                ),
              },
              {
                path: 'settings/tax',
                lazy: guardedPage(
                  () => import('./features/settings/tax-rates-page'),
                  'TaxRatesPage',
                  'settings.read',
                ),
              },
              {
                path: 'settings/users',
                lazy: guardedPage(
                  () => import('./features/users/users-page'),
                  'UsersPage',
                  'users.read',
                ),
              },
              {
                path: 'settings/users/:id',
                lazy: guardedPage(
                  () => import('./features/users/user-detail-page'),
                  'UserDetailPage',
                  'users.read',
                ),
              },
              {
                path: 'settings/invitations',
                lazy: guardedPage(
                  () => import('./features/users/invitations-page'),
                  'InvitationsPage',
                  'users.read',
                ),
              },
              {
                path: 'settings/roles',
                lazy: guardedPage(
                  () => import('./features/users/roles-page'),
                  'RolesPage',
                  'users.read',
                ),
              },
              {
                path: 'orders',
                lazy: guardedPage(
                  () => import('./features/orders/orders-page'),
                  'OrdersPage',
                  'orders.read',
                ),
              },
              {
                path: 'orders/new',
                lazy: guardedPage(
                  () => import('./features/orders/create-order-page'),
                  'CreateOrderPage',
                  'orders.create',
                ),
              },
              {
                path: 'orders/review',
                lazy: guardedPage(
                  () => import('./features/orders/review-queue-page'),
                  'ReviewQueuePage',
                  'orders.approve',
                ),
              },
              {
                path: 'orders/:id',
                lazy: guardedPage(
                  () => import('./features/orders/order-detail-page'),
                  'OrderDetailPage',
                  'orders.read',
                ),
              },
              {
                path: 'pick-tasks',
                lazy: guardedPage(
                  () => import('./features/fulfilment/pick-queue-page'),
                  'PickQueuePage',
                  'picking.perform',
                ),
              },
              {
                path: 'pick-tasks/:id',
                lazy: guardedPage(
                  () => import('./features/fulfilment/pick-task-page'),
                  'PickTaskPage',
                  'picking.perform',
                ),
              },
              {
                path: 'trips',
                lazy: guardedPage(
                  () => import('./features/fulfilment/trips-page'),
                  'TripsPage',
                  'trips.read',
                ),
              },
              {
                path: 'trips/new',
                lazy: guardedPage(
                  () => import('./features/fulfilment/trip-plan-page'),
                  'TripPlanPage',
                  'trips.manage',
                ),
              },
              {
                path: 'trips/:id',
                lazy: guardedPage(
                  () => import('./features/fulfilment/trip-detail-page'),
                  'TripDetailPage',
                  'trips.read',
                ),
              },
              {
                path: 'delivery-trips/:id/check-in',
                lazy: guardedPage(
                  () => import('./features/fulfilment/check-in-page'),
                  'TripCheckInPage',
                  'trips.manage',
                ),
              },
              {
                path: 'returns',
                lazy: guardedPage(
                  () => import('./features/returns/returns-page'),
                  'ReturnsPage',
                  'orders.read',
                ),
              },
              {
                path: 'returns/:id',
                lazy: guardedPage(
                  () => import('./features/returns/return-detail-page'),
                  'ReturnDetailPage',
                  'orders.read',
                ),
              },
              {
                path: 'receivables/balances',
                lazy: guardedPage(
                  () => import('./features/receivables/balances-page'),
                  'ReceivableBalancesPage',
                  'receivables.read',
                ),
              },
              {
                path: 'receivables/balances/:retailerId',
                lazy: guardedPage(
                  () => import('./features/receivables/ledger-page'),
                  'RetailerLedgerPage',
                  'receivables.read',
                ),
              },
              {
                path: 'receivables/opening-balances',
                lazy: guardedPage(
                  () => import('./features/receivables/opening-balances-page'),
                  'OpeningBalancesPage',
                  'imports.opening-balances',
                ),
              },
              {
                path: 'receivables/opening-balances/:id',
                lazy: guardedPage(
                  () => import('./features/receivables/opening-balances-page'),
                  'OpeningBalancesImportDetailPage',
                  'imports.opening-balances',
                ),
              },
              {
                path: 'payments',
                lazy: guardedPage(
                  () => import('./features/receivables/payments-page'),
                  'PaymentsPage',
                  'receivables.read',
                ),
              },
              {
                path: 'receivables/adjustments',
                lazy: guardedPage(
                  () => import('./features/receivables/adjustments-page'),
                  'ReceivableAdjustmentsPage',
                  'receivables.read',
                ),
              },
              {
                path: 'receivables/:retailerId/statement',
                lazy: guardedPage(
                  () => import('./features/receivables/statement-page'),
                  'RetailerStatementPage',
                  'receivables.read',
                ),
              },
              {
                path: 'audit-log',
                lazy: guardedPage(
                  () => import('./features/control/audit-log-page'),
                  'AuditLogPage',
                  'audit.read',
                ),
              },
              {
                path: 'discrepancies',
                lazy: guardedPage(
                  () => import('./features/control/discrepancies-page'),
                  'DiscrepanciesPage',
                  'discrepancies.read',
                ),
              },
              {
                path: 'exports',
                lazy: page(() => import('./features/exports/my-exports-page'), 'MyExportsPage'),
              },
              {
                path: 'onboarding',
                lazy: guardedPage(
                  () => import('./features/onboarding/onboarding-page'),
                  'OnboardingPage',
                  'settings.read',
                ),
              },
              {
                path: '*',
                lazy: page(() => import('./features/system/not-found-page'), 'NotFoundPage'),
              },
            ],
          },
        ],
      },
    ],
  },
];
