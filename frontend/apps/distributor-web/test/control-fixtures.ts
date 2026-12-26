import type {
  AuditEntry,
  DashboardSummary,
  Discrepancy,
  ExportJob,
  Notification,
  OnboardingChecklist,
  OnboardingStep,
  Payment,
  ReceivableAdjustment,
  RetailerStatement,
  StatementEntry,
} from '@distributor/api-client';
import { money } from './order-fixtures';

export const payment = (overrides: Partial<Payment> = {}): Payment => ({
  id: 'pay-1',
  paymentNo: 'PAY-000001',
  retailerId: 'ret-1',
  retailerName: 'Rahman General Store',
  source: 'ACCOUNTANT',
  status: 'VERIFIED',
  amount: money(150000),
  method: 'CASH',
  reference: null,
  paidOn: '2026-12-20',
  collectedBy: null,
  collectedByName: null,
  rejectionReason: null,
  tripId: null,
  collectedAt: null,
  createdAt: '2026-12-20T08:00:00Z',
  version: 1,
  ...overrides,
});

export const fieldCollection = (overrides: Partial<Payment> = {}): Payment =>
  payment({
    id: 'pay-2',
    paymentNo: 'PAY-000002',
    source: 'FIELD',
    status: 'PENDING_VERIFICATION',
    amount: money(250000),
    collectedBy: 'user-driver',
    collectedAt: '2026-12-21T09:30:00Z',
    tripId: 'trip-1',
    ...overrides,
  });

export const adjustment = (
  overrides: Partial<ReceivableAdjustment> = {},
): ReceivableAdjustment => ({
  id: 'adj-1',
  retailerId: 'ret-1',
  retailerName: 'Rahman General Store',
  amount: money(-50000),
  reason: 'Goodwill credit for a damaged crate',
  status: 'PENDING',
  requestedBy: { id: 'user-acc', name: 'Karim Accountant' },
  decidedBy: null,
  decidedAt: null,
  selfApproved: false,
  receivableEntryId: null,
  createdAt: '2026-12-21T10:00:00Z',
  version: 1,
  ...overrides,
});

export const statementEntry = (overrides: Partial<StatementEntry> = {}): StatementEntry => ({
  entryId: 'se-1',
  effectiveDate: '2026-12-05',
  createdAt: '2026-12-05T08:00:00Z',
  type: 'INVOICE',
  documentNo: 'INV-100',
  reason: null,
  amount: money(100000),
  runningBalance: money(1100000),
  ...overrides,
});

export const statement = (overrides: Partial<RetailerStatement> = {}): RetailerStatement => ({
  retailerId: 'ret-1',
  retailerName: 'Rahman General Store',
  from: '2026-12-01',
  to: '2026-12-22',
  opening: money(1000000),
  entries: [
    statementEntry(),
    statementEntry({
      entryId: 'se-2',
      effectiveDate: '2026-12-10',
      type: 'PAYMENT',
      documentNo: 'PAY-000001',
      amount: money(-300000),
      runningBalance: money(800000),
    }),
  ],
  closing: money(800000),
  ...overrides,
});

export const discrepancy = (overrides: Partial<Discrepancy> = {}): Discrepancy => ({
  id: 'disc-1',
  type: 'SHORT_PICK',
  refType: 'PICK_TASK',
  refId: 'task-1',
  warehouse: { id: 'wh-1', name: 'Dhaka Central' },
  product: { id: 'prod-1', sku: 'COLA-250', name: 'Cola 250 ml' },
  qtyBase: 12,
  reason: 'DAMAGED',
  status: 'OPEN',
  resolution: null,
  resolutionNote: null,
  resolvedBy: null,
  resolvedAt: null,
  createdAt: '2026-12-21T11:00:00Z',
  version: 1,
  ...overrides,
});

export const auditEntry = (overrides: Partial<AuditEntry> = {}): AuditEntry => ({
  id: 'aud-1',
  createdAt: '2026-12-21T12:00:00Z',
  actor: { type: 'USER', id: 'user-1', name: 'Rahim Uddin' },
  action: 'retailer.updated',
  entityType: 'retailer',
  entityId: '0193e0a2-7c41-7d1e-9f5a-1b2c3d4e5f60',
  before: { name: 'Rahman Store', creditLimitMinor: 500000, status: 'ACTIVE' },
  after: { name: 'Rahman General Store', creditLimitMinor: 500000, phone: '01711-000000' },
  reason: null,
  requestId: 'req-77',
  ...overrides,
});

export const dashboard = (overrides: Partial<DashboardSummary> = {}): DashboardSummary => ({
  generatedAt: '2026-12-22T04:00:00Z',
  businessDate: '2026-12-22',
  timeZone: 'Asia/Dhaka',
  warehouseId: null,
  ordersByStatus: [
    { status: 'SUBMITTED', count: 4, total: money(400000) },
    { status: 'ACCEPTED', count: 9, total: money(1200000) },
    { status: 'DELIVERED', count: 3, total: money(300000) },
  ],
  throughput: { ordersToday: 16, deliveredToday: 3 },
  pendingWork: {
    ordersOnHold: 2,
    stockAdjustments: 1,
    receivableAdjustments: 3,
    paymentsToVerify: 5,
    returnsToDecide: 0,
    openDiscrepancies: 7,
  },
  onHold: 2,
  openDiscrepancies: 7,
  lowStock: [
    {
      warehouseId: 'wh-1',
      productId: 'prod-1',
      sku: 'COLA-250',
      name: 'Cola 250 ml',
      onHand: 20,
      reserved: 12,
      available: 8,
    },
  ],
  receivables: {
    currency: 'BDT',
    retailersOwing: 14,
    totalOutstanding: money(98765400),
    retailersOverLimit: 2,
    pendingPayments: 5,
    pendingPaymentsAmount: money(1250000),
  },
  ...overrides,
});

export const exportJob = (overrides: Partial<ExportJob> = {}): ExportJob => ({
  id: 'exp-1',
  type: 'ORDERS',
  status: 'QUEUED',
  rowCount: null,
  fileSizeBytes: null,
  errorMessage: null,
  createdAt: '2026-12-22T04:00:00Z',
  finishedAt: null,
  expiresAt: null,
  downloadUrl: null,
  version: 1,
  ...overrides,
});

export const notification = (overrides: Partial<Notification> = {}): Notification => ({
  id: 'n-1',
  templateKey: 'payment.to_verify',
  title: 'Payment to verify',
  body: 'A field collection of 2,500.00 is waiting.',
  payload: {},
  readAt: null,
  createdAt: '2026-12-22T03:00:00Z',
  ...overrides,
});

export const onboardingStep = (
  overrides: Partial<OnboardingStep> & Pick<OnboardingStep, 'key'>,
): OnboardingStep => ({ required: true, done: true, count: 3, ...overrides });

export const checklist = (overrides: Partial<OnboardingChecklist> = {}): OnboardingChecklist => ({
  steps: [
    onboardingStep({ key: 'WAREHOUSE' }),
    onboardingStep({ key: 'PRODUCTS' }),
    onboardingStep({ key: 'PRICE_LIST' }),
    onboardingStep({ key: 'ROUTES' }),
    onboardingStep({ key: 'RETAILERS' }),
    onboardingStep({ key: 'TEAM', required: false, done: false, count: 0 }),
    onboardingStep({ key: 'OPENING_STOCK', required: false, done: false, count: 0 }),
    onboardingStep({ key: 'OPENING_BALANCES', required: false, done: false, count: 0 }),
  ],
  goLiveDate: null,
  live: false,
  readyToGoLive: true,
  ...overrides,
});
