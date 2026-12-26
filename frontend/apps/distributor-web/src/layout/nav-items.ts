import {
  ArrowLeftRight,
  BadgeDollarSign,
  Download,
  History,
  Rocket,
  Scale,
  TriangleAlert,
  Boxes,
  Building2,
  ClipboardCheck,
  ClipboardList,
  FolderTree,
  FileSpreadsheet,
  HandCoins,
  ShoppingCart,
  FilePlus,
  Home,
  KeyRound,
  Mail,
  PackageCheck,
  PackageOpen,
  PackagePlus,
  Percent,
  Receipt,
  Route,
  ScanBarcode,
  ShieldCheck,
  ShoppingBasket,
  Store,
  Tag,
  Tags,
  Truck,
  Undo2,
  Upload,
  UserCircle,
  Users,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  labelKey: string;
  icon: LucideIcon;
  /** Hidden (not greyed out) without this permission (UX 3.2). */
  permission?: string;
  end?: boolean;
  /**
   * Open with a full page load. The delivery PWA is served with its own Permissions-Policy
   * (geolocation allowed), and a policy belongs to the document, so a client-side navigation
   * from the staff app would keep the staff policy (FE-9.02).
   */
  reloadDocument?: boolean;
}

export interface NavGroup {
  id: string;
  /** No heading for the first group. */
  labelKey?: string;
  items: NavItem[];
}

/** Side navigation, grouped as in the UX doc: master data, settings, access, system. */
export const NAV_GROUPS: NavGroup[] = [
  { id: 'main', items: [{ to: '/', labelKey: 'nav.home', icon: Home, end: true }] },
  {
    id: 'master',
    labelKey: 'nav.groups.master',
    items: [
      {
        to: '/master/retailers',
        labelKey: 'nav.retailers',
        icon: Store,
        permission: 'retailers.read',
      },
      {
        to: '/master/products',
        labelKey: 'nav.products',
        icon: ShoppingBasket,
        permission: 'catalogue.read',
      },
      {
        to: '/master/categories',
        labelKey: 'nav.categories',
        icon: FolderTree,
        permission: 'catalogue.read',
      },
      {
        to: '/master/price-lists',
        labelKey: 'nav.priceLists',
        icon: Tags,
        permission: 'pricing.read',
      },
      {
        to: '/master/discount-rules',
        labelKey: 'nav.discountRules',
        icon: Tag,
        permission: 'pricing.read',
      },
      {
        to: '/master/warehouses',
        labelKey: 'nav.warehouses',
        icon: Warehouse,
        permission: 'warehouses.read',
      },
      { to: '/master/routes', labelKey: 'nav.routes', icon: Route, permission: 'routes.read' },
      {
        to: '/master/imports',
        labelKey: 'nav.imports',
        icon: Upload,
        permission: 'imports.catalogue',
      },
    ],
  },
  {
    id: 'sales',
    labelKey: 'nav.groups.sales',
    items: [
      {
        to: '/orders',
        labelKey: 'nav.orders',
        icon: ShoppingCart,
        permission: 'orders.read',
        end: true,
      },
      {
        to: '/orders/new',
        labelKey: 'nav.newOrder',
        icon: FilePlus,
        permission: 'orders.create',
      },
      {
        to: '/orders/review',
        labelKey: 'nav.orderReview',
        icon: ClipboardCheck,
        permission: 'orders.approve',
      },
      {
        to: '/returns',
        labelKey: 'nav.returns',
        icon: Undo2,
        permission: 'orders.read',
      },
      {
        to: '/receivables/balances',
        labelKey: 'nav.receivables',
        icon: HandCoins,
        permission: 'receivables.read',
      },
      {
        to: '/payments',
        labelKey: 'nav.payments',
        icon: BadgeDollarSign,
        permission: 'receivables.read',
      },
      {
        to: '/receivables/adjustments',
        labelKey: 'nav.receivableAdjustments',
        icon: Scale,
        permission: 'receivables.read',
      },
      {
        to: '/receivables/opening-balances',
        labelKey: 'nav.openingBalances',
        icon: FileSpreadsheet,
        permission: 'imports.opening-balances',
      },
    ],
  },
  {
    id: 'stock',
    labelKey: 'nav.groups.stock',
    items: [
      {
        to: '/stock',
        labelKey: 'nav.stockOverview',
        icon: Boxes,
        permission: 'stock.read',
        end: true,
      },
      {
        to: '/stock/movements',
        labelKey: 'nav.stockMovements',
        icon: ArrowLeftRight,
        permission: 'stock.read',
      },
      {
        to: '/stock/receipts/new',
        labelKey: 'nav.stockReceipt',
        icon: PackagePlus,
        permission: 'stock.receive',
      },
      {
        to: '/stock/adjustments',
        labelKey: 'nav.stockAdjustments',
        icon: ClipboardCheck,
        permission: 'stock.read',
      },
      {
        to: '/stock/counts',
        labelKey: 'nav.stockCounts',
        icon: ClipboardList,
        permission: 'stock.read',
      },
      {
        to: '/stock/opening-import',
        labelKey: 'nav.stockOpening',
        icon: PackageOpen,
        permission: 'imports.opening-stock',
      },
    ],
  },
  {
    id: 'warehouse',
    labelKey: 'nav.groups.warehouse',
    items: [
      {
        to: '/pick-tasks',
        labelKey: 'nav.pickQueue',
        icon: ScanBarcode,
        permission: 'picking.perform',
      },
      { to: '/trips', labelKey: 'nav.trips', icon: Truck, permission: 'trips.read' },
      {
        to: '/delivery',
        labelKey: 'nav.myDeliveries',
        icon: PackageCheck,
        permission: 'deliveries.perform',
        reloadDocument: true,
      },
    ],
  },
  {
    id: 'control',
    labelKey: 'nav.groups.control',
    items: [
      {
        to: '/discrepancies',
        labelKey: 'nav.discrepancies',
        icon: TriangleAlert,
        permission: 'discrepancies.read',
      },
      { to: '/audit-log', labelKey: 'nav.auditLog', icon: History, permission: 'audit.read' },
    ],
  },
  {
    id: 'settings',
    labelKey: 'nav.groups.settings',
    items: [
      {
        to: '/onboarding',
        labelKey: 'nav.onboarding',
        icon: Rocket,
        permission: 'settings.read',
      },
      {
        to: '/settings/general',
        labelKey: 'nav.settingsGeneral',
        icon: Building2,
        permission: 'settings.read',
      },
      {
        to: '/settings/ordering',
        labelKey: 'nav.settingsOrdering',
        icon: Receipt,
        permission: 'settings.read',
      },
      {
        to: '/settings/portal',
        labelKey: 'nav.settingsPortal',
        icon: Truck,
        permission: 'settings.read',
      },
      { to: '/settings/tax', labelKey: 'nav.taxRates', icon: Percent, permission: 'settings.read' },
    ],
  },
  {
    id: 'access',
    labelKey: 'nav.groups.access',
    items: [
      { to: '/settings/users', labelKey: 'nav.users', icon: Users, permission: 'users.read' },
      {
        to: '/settings/invitations',
        labelKey: 'nav.invitations',
        icon: Mail,
        permission: 'users.read',
      },
      { to: '/settings/roles', labelKey: 'nav.roles', icon: ShieldCheck, permission: 'users.read' },
    ],
  },
  {
    id: 'system',
    labelKey: 'nav.groups.system',
    items: [
      { to: '/exports', labelKey: 'nav.myExports', icon: Download },
      { to: '/account', labelKey: 'nav.account', icon: UserCircle },
      { to: '/health', labelKey: 'nav.health', icon: KeyRound },
    ],
  },
];

/** Items that stay in the phone bottom bar (after Home); the rest are under "More". */
export const PHONE_BAR_ITEMS = [
  '/master/retailers',
  '/master/products',
  '/master/price-lists',
] as const;

/** Flat list of every entry (home quick links). */
export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);
