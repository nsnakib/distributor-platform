/**
 * Error codes the UI translates (API design 8.1 generic, 8.2 authentication and identity, 8.3
 * catalogue, pricing and imports), plus the
 * client-side NETWORK_ERROR. Any other code falls back to a message chosen by HTTP status.
 * Feature sprints add their sections (8.3–8.6) here together with en/bn messages.
 */
export const KNOWN_ERROR_CODES = [
  // 8.1 Generic
  'VALIDATION_FAILED',
  'INVALID_CURSOR',
  'INVALID_SORT_FIELD',
  'IDEMPOTENCY_KEY_REQUIRED',
  'PERMISSION_DENIED',
  'NOT_FOUND',
  'TENANT_NOT_FOUND',
  'TENANT_SUSPENDED',
  'CONFLICT_DUPLICATE',
  'IDEMPOTENCY_REQUEST_IN_PROGRESS',
  'VERSION_CONFLICT',
  'PRECONDITION_REQUIRED',
  'IDEMPOTENCY_KEY_REUSED',
  'RESOURCE_ARCHIVED',
  'PLAN_LIMIT_REACHED',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
  // 8.2 Authentication and identity
  'AUTH_REQUIRED',
  'AUTH_TOKEN_EXPIRED',
  'AUTH_TOKEN_INVALID',
  'AUTH_INVALID_CREDENTIALS',
  'AUTH_ACCOUNT_LOCKED',
  'AUTH_ACCOUNT_DISABLED',
  'AUTH_MFA_REQUIRED',
  'AUTH_MFA_INVALID',
  'AUTH_REFRESH_INVALID',
  'AUTH_REFRESH_REUSED',
  'AUTH_LOGIN_METHOD_MISMATCH',
  'TENANT_MISMATCH',
  'CSRF_TOKEN_INVALID',
  'ORIGIN_NOT_ALLOWED',
  'OTP_INVALID',
  'OTP_EXPIRED',
  'OTP_TOO_MANY_ATTEMPTS',
  'OTP_RESEND_TOO_SOON',
  'OTP_RATE_LIMITED',
  'OTP_DAILY_CAP_REACHED',
  'SMS_DELIVERY_FAILED',
  'INVITATION_INVALID',
  'INVITATION_EXPIRED',
  'PASSWORD_RESET_TOKEN_INVALID',
  'PASSWORD_POLICY_VIOLATION',
  'LAST_OWNER',
  // 8.3 Catalogue, pricing, imports
  'CATEGORY_DEPTH_EXCEEDED',
  'CATEGORY_IN_USE',
  'UNIT_IN_USE',
  'TAX_RATE_IN_USE',
  'ROUTE_IN_USE',
  'WAREHOUSE_HAS_STOCK',
  'PRICE_LIST_IN_USE',
  'DISCOUNT_RULE_INVALID',
  'IMPORT_NOT_CANCELLABLE',
  'IMPORT_VALIDATION_FAILED',
  'IMPORT_TYPE_NOT_ALLOWED',
  // 8.4 Orders, 8.5 stock, 8.3 opening imports (Sprint 3)
  'PRICE_NOT_FOUND',
  'OPENING_IMPORT_ALREADY_APPLIED',
  'OPENING_IMPORT_AFTER_GO_LIVE',
  'ORDER_INVALID_TRANSITION',
  'ORDER_NOT_EDITABLE',
  'ORDER_EMPTY',
  'ORDER_PRODUCT_INACTIVE',
  'ORDER_RETAILER_BLOCKED',
  'ORDER_REASON_REQUIRED',
  'ORDER_MANUAL_DISCOUNT_NOT_ALLOWED',
  'ORDER_SELF_APPROVAL',
  'STOCK_INSUFFICIENT',
  // 8.6 Picking and delivery trips (Sprint 5)
  'PICK_TASK_INVALID_TRANSITION',
  'PICK_QUANTITY_EXCEEDS_REQUIRED',
  'PICK_LINES_INCOMPLETE',
  'PICK_NOTHING_PICKED',
  'TRIP_INVALID_TRANSITION',
  'TRIP_ORDER_NOT_PACKED',
  'TRIP_ORDER_ROUTE_MISMATCH',
  'TRIP_ORDER_WAREHOUSE_MISMATCH',
  'TRIP_ORDER_ALREADY_PLANNED',
  'TRIP_EMPTY',
  // 8.6 Deliveries, returns and check-in (Sprint 6)
  'DELIVERIES_UNRESOLVED',
  'DELIVERY_INVALID_TRANSITION',
  'DELIVERY_NOT_ASSIGNED',
  'DELIVERY_QUANTITY_MISMATCH',
  'SYNC_BATCH_TOO_LARGE',
  'RETURN_QUANTITY_EXCEEDS_DELIVERED',
  'RETURN_ORDER_NOT_DELIVERED',
  'RETURN_INVALID_TRANSITION',
  'RETURN_SELF_APPROVAL',
  'PAYMENT_AMOUNT_INVALID',
  'PAYMENT_METHOD_NOT_ALLOWED',
  'TRIP_CHECK_IN_INCOMPLETE',
  'ORDER_DELIVERY_RETURN_PENDING',
  // Sprint 7 and codes the backend lists that had no shared wording yet
  'ADJUSTMENT_INVALID_TRANSITION',
  'ADJUSTMENT_SELF_APPROVAL',
  'CART_EMPTY',
  'CART_VERSION_CONFLICT',
  'CURRENCY_MISMATCH',
  'DISCREPANCY_ALREADY_RESOLVED',
  'EXPORT_EXPIRED',
  'EXPORT_NOT_READY',
  'INVITATION_NOT_PENDING',
  'METHOD_NOT_ALLOWED',
  'ONBOARDING_INCOMPLETE',
  'ORDER_NO_PRICE',
  'PAYMENT_INVALID_TRANSITION',
  'RECEIPT_INVALID',
  'RECEIVABLE_ADJUSTMENT_INVALID_TRANSITION',
  'RECEIVABLE_ADJUSTMENT_SELF_APPROVAL',
  'PAYMENT_SELF_VERIFICATION',
  'RETURN_WINDOW_EXPIRED',
  'STOCK_COUNT_INVALID',
  'STOCK_COUNT_INVALID_TRANSITION',
  'UNSUPPORTED_MEDIA_TYPE',
  // Client-side
  'NETWORK_ERROR',
] as const;

/** Field-level codes in `errors[].code` under VALIDATION_FAILED (API design 8.7). */
export const FIELD_ERROR_CODES = [
  'REQUIRED',
  'INVALID_FORMAT',
  'MIN_VALUE',
  'MAX_VALUE',
  'MAX_LENGTH',
  'PHONE_INVALID',
  'EMAIL_INVALID',
  'UNKNOWN_FIELD',
  // Field codes the API sends under VALIDATION_FAILED (portal forms, D52)
  'DUPLICATE',
  'INVALID_VALUE',
  'INVALID_REFERENCE',
  'MAX_ITEMS',
] as const;

export const STATUS_FALLBACKS = [
  '400',
  '401',
  '403',
  '404',
  '409',
  '410',
  '412',
  '413',
  '422',
  '423',
  '428',
  '429',
  '500',
  '503',
] as const;

const known = new Set<string>(KNOWN_ERROR_CODES);
const fieldCodes = new Set<string>(FIELD_ERROR_CODES);
const statuses = new Set<string>(STATUS_FALLBACKS);

export const isKnownErrorCode = (code: string): boolean => known.has(code);
export const isFieldErrorCode = (code: string): boolean => fieldCodes.has(code);

/** Message key for a problem: the code when known, else the HTTP status bucket. */
export const errorMessageKey = (code: string, status: number): string => {
  if (known.has(code)) return `errors.codes.${code}`;
  const bucket = String(status);
  if (statuses.has(bucket)) return `errors.status.${bucket}`;
  if (status >= 500) return 'errors.status.500';
  return 'errors.status.default';
};
