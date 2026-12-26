| | |
|---|---|
| **Status** | Generated from the contract |
| **Owner** | Backend lead |
| **Source** | `backend/src/main/resources/openapi/api-v1.yaml` (201 operations) |

# Internal API reference

One table per tag, generated from the OpenAPI contract so it cannot drift from it. The contract is the source of truth for request and response shapes; the design rules (errors, idempotency, pagination, ETags) are in the API design document. Regenerate after a contract change with `python3 .doc-sources/tools/gen_api_reference.py`.

## meta

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/meta/version` | `anonymous` | `getVersion` | Build and API version |

## auth

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| POST | `/auth/invitations/accept` | `anonymous` | `acceptInvitation` | Accept an invitation. EMAIL_PASSWORD sets a password and logs in (200); PHONE_OTP creates the user (204), who then logs in by OTP. |
| POST | `/auth/invitations/preview` | `anonymous` | `previewInvitation` | Invitation details for a token (POST so the single-use token stays out of URLs and logs) |
| POST | `/auth/login` | `anonymous` | `login` | Staff email + password login (sets __Host-rt and __Host-csrf cookies) |
| POST | `/auth/logout` | `cookie+csrf` | `logout` | Revoke the current session and clear cookies |
| POST | `/auth/logout-all` | `authenticated` | `logoutAll` | Revoke every session of the caller |
| POST | `/auth/otp/request` | `anonymous` | `requestStaffOtp` | Staff phone OTP request (PHONE_OTP users only; always 202) |
| POST | `/auth/otp/verify` | `anonymous` | `verifyStaffOtp` | Staff phone OTP verify and log in |
| POST | `/auth/password-reset/confirm` | `anonymous` | `confirmPasswordReset` | Set a new password with the reset token (revokes all sessions) |
| POST | `/auth/password-reset/request` | `anonymous` | `requestPasswordReset` | Send a reset e-mail (always 202, no enumeration) |
| POST | `/auth/password/change` | `authenticated` | `changePassword` | Change own password (revokes other sessions) |
| POST | `/auth/refresh` | `cookie+csrf` | `refresh` | Rotate the refresh token (cookie + X-CSRF-Token) |

## portal-auth

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| POST | `/portal/auth/otp/request` | `anonymous` | `requestPortalOtp` | Retailer OTP request (shop host; always 202) |
| POST | `/portal/auth/otp/verify` | `anonymous` | `verifyPortalOtp` | Retailer OTP verify and log in |
| GET | `/portal/me` | `portal.account.read` | `getPortalMe` | The signed-in retailer and the distributor (shop host only) |

## me

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/me` | `authenticated` | `getMe` | Current user, roles, permissions and tenant summary |
| PATCH | `/me` | `authenticated` | `updateMe` | Update own name and language |

## users

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/roles` | `users.read` | `listRoles` | Roles and their permissions (read-only) |
| GET | `/users` | `users.read` | `listUsers` | List staff users |
| GET | `/users/{id}` | `users.read` | `getUser` |  |
| PATCH | `/users/{id}` | `users.manage` | `updateUser` | Update name, phone, language |
| POST | `/users/{id}/deactivate` | `users.manage` | `deactivateUser` | Disable the user and revoke their sessions |
| POST | `/users/{id}/reactivate` | `users.manage` | `reactivateUser` |  |
| PUT | `/users/{id}/roles` | `users.manage` | `replaceUserRoles` | Replace the role set (cannot remove the last Owner) |
| GET | `/users/{id}/warehouses` | `users.read` | `getUserWarehouses` | Warehouses a user works in |
| PUT | `/users/{id}/warehouses` | `users.manage` | `replaceUserWarehouses` | Replace the warehouses of a user |

## invitations

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/invitations` | `users.read` | `listInvitations` |  |
| POST | `/invitations` | `users.manage` | `createInvitation` | Invite a staff user (e-mail link or SMS link) |
| POST | `/invitations/{id}/resend` | `users.manage` | `resendInvitation` | Re-send with a new token (and a new 7-day expiry) |
| POST | `/invitations/{id}/revoke` | `users.manage` | `revokeInvitation` |  |

## platform

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| POST | `/platform/auth/login` | `anonymous` | `platformLogin` | Platform admin login (e-mail + password + TOTP), console host only |
| GET | `/platform/tenants` | `platform.tenants.read` | `listTenants` |  |
| POST | `/platform/tenants` | `platform.tenants.manage` | `createTenant` | Create a tenant in this cell and invite its first Owner |
| GET | `/platform/tenants/{id}` | `platform.tenants.read` | `getTenant` |  |

## catalogue

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/categories` | `catalogue.read` | `listCategories` | List categories |
| POST | `/categories` | `catalogue.manage` | `createCategory` | Create Category |
| GET | `/categories/{id}` | `catalogue.read` | `getCategory` | Get Category |
| PATCH | `/categories/{id}` | `catalogue.manage` | `updateCategory` | Update Category (JSON merge patch) |
| POST | `/categories/{id}/archive` | `catalogue.manage` | `archiveCategory` | Archive Category |
| POST | `/categories/{id}/restore` | `catalogue.manage` | `restoreCategory` | Restore Category |
| GET | `/products` | `catalogue.read` | `listProducts` | List products |
| POST | `/products` | `catalogue.manage` | `createProduct` | Create Product |
| GET | `/products/{id}` | `catalogue.read` | `getProduct` | Get Product |
| PATCH | `/products/{id}` | `catalogue.manage` | `updateProduct` | Update Product (JSON merge patch) |
| POST | `/products/{id}/archive` | `catalogue.manage` | `archiveProduct` | Archive Product |
| POST | `/products/{id}/restore` | `catalogue.manage` | `restoreProduct` | Restore Product |
| GET | `/products/{id}/units` | `catalogue.read` | `listProductUnits` | List a product's units |
| POST | `/products/{id}/units` | `catalogue.manage` | `createProductUnit` | Add a unit (for example CASE with factor 24) |
| PATCH | `/products/{id}/units/{unitId}` | `catalogue.manage` | `updateProductUnit` | Rename a unit or change its factor (the factor is immutable once a price uses the unit) |
| POST | `/products/{id}/units/{unitId}/archive` | `catalogue.manage` | `archiveProductUnit` | Archive a unit (the base unit cannot be archived) |
| GET | `/tax-rates` | `settings.read` | `listTaxRates` | List taxrates |
| POST | `/tax-rates` | `settings.manage` | `createTaxRate` | Create TaxRate |
| GET | `/tax-rates/{id}` | `settings.read` | `getTaxRate` | Get TaxRate |
| PATCH | `/tax-rates/{id}` | `settings.manage` | `updateTaxRate` | Update TaxRate (JSON merge patch) |
| POST | `/tax-rates/{id}/archive` | `settings.manage` | `archiveTaxRate` | Archive TaxRate |
| GET | `/warehouses` | `warehouses.read` | `listWarehouses` | List warehouses |
| POST | `/warehouses` | `warehouses.manage` | `createWarehouse` | Create Warehouse |
| GET | `/warehouses/{id}` | `warehouses.read` | `getWarehouse` | Get Warehouse |
| PATCH | `/warehouses/{id}` | `warehouses.manage` | `updateWarehouse` | Update Warehouse (JSON merge patch) |
| POST | `/warehouses/{id}/archive` | `warehouses.manage` | `archiveWarehouse` | Archive Warehouse |
| POST | `/warehouses/{id}/restore` | `warehouses.manage` | `restoreWarehouse` | Restore Warehouse |

## partners

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/retailers` | `retailers.read` | `listRetailers` | List retailers |
| POST | `/retailers` | `retailers.manage` | `createRetailer` | Create Retailer |
| GET | `/retailers/{id}` | `retailers.read` | `getRetailer` | Get Retailer |
| PATCH | `/retailers/{id}` | `retailers.manage` | `updateRetailer` | Update Retailer (JSON merge patch) |
| POST | `/retailers/{id}/archive` | `retailers.manage` | `archiveRetailer` | Archive Retailer |
| POST | `/retailers/{id}/block` | `retailers.manage` | `blockRetailer` | Block Retailer |
| PUT | `/retailers/{id}/credit` | `retailers.credit.manage` | `setRetailerCredit` | Set the credit limit and price list (audited) |
| POST | `/retailers/{id}/unblock` | `retailers.manage` | `unblockRetailer` | Unblock Retailer |
| GET | `/routes` | `routes.read` | `listRoutes` | List routes |
| POST | `/routes` | `routes.manage` | `createRoute` | Create Route |
| GET | `/routes/{id}` | `routes.read` | `getRoute` | Get Route |
| PATCH | `/routes/{id}` | `routes.manage` | `updateRoute` | Update Route (JSON merge patch) |
| POST | `/routes/{id}/archive` | `routes.manage` | `archiveRoute` | Archive Route |
| GET | `/routes/{id}/assignments` | `routes.read` | `listRouteAssignments` | Sales reps assigned to a route |
| PUT | `/routes/{id}/assignments` | `routes.manage` | `replaceRouteAssignments` | Replace the assigned sales reps |
| POST | `/routes/{id}/restore` | `routes.manage` | `restoreRoute` | Restore Route |

## pricing

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/discount-rules` | `pricing.read` | `listDiscountRules` | List discountrules |
| POST | `/discount-rules` | `pricing.manage` | `createDiscountRule` | Create DiscountRule |
| GET | `/discount-rules/{id}` | `pricing.read` | `getDiscountRule` | Get DiscountRule |
| PATCH | `/discount-rules/{id}` | `pricing.manage` | `updateDiscountRule` | Update DiscountRule (JSON merge patch) |
| POST | `/discount-rules/{id}/archive` | `pricing.manage` | `archiveDiscountRule` | Archive DiscountRule |
| GET | `/price-lists` | `pricing.read` | `listPriceLists` | List pricelists |
| POST | `/price-lists` | `pricing.manage` | `createPriceList` | Create PriceList |
| GET | `/price-lists/{id}` | `pricing.read` | `getPriceList` | Get PriceList |
| PATCH | `/price-lists/{id}` | `pricing.manage` | `updatePriceList` | Update PriceList (JSON merge patch) |
| POST | `/price-lists/{id}/archive` | `pricing.manage` | `archivePriceList` | Archive PriceList |
| GET | `/price-lists/{id}/items` | `pricing.read` | `listPriceListItems` | Items of a price list |
| PUT | `/price-lists/{id}/items` | `pricing.manage` | `upsertPriceListItems` | Add or change up to 500 prices at once |
| DELETE | `/price-lists/{id}/items/{itemId}` | `pricing.manage` | `deletePriceListItem` | Remove one price |
| POST | `/price-lists/{id}/restore` | `pricing.manage` | `restorePriceList` | Restore PriceList |

## settings

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/tenant-settings` | `settings.read` | `getTenantSettings` | Settings of the tenant |
| PATCH | `/tenant-settings` | `settings.manage` | `updateTenantSettings` | Change settings (JSON merge patch) |

## imports

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/imports` | `imports.catalogue` | `listImports` | Import jobs of the tenant |
| GET | `/imports/templates/{type}` | `imports.catalogue` | `downloadImportTemplate` | CSV template with a header row and an example row |
| GET | `/imports/{id}` | `imports.catalogue` | `getImport` | Job status |
| POST | `/imports/{id}/cancel` | `imports.catalogue` | `cancelImport` | Cancel while QUEUED or VALIDATING |
| GET | `/imports/{id}/error-report` | `imports.catalogue` | `downloadImportErrorReport` | CSV of row, column, code and message |
| POST | `/imports/{type}` | `imports.catalogue|imports.opening-stock|imports.opening-balances` | `createImport` | Upload a CSV; validated and applied as one all-or-nothing job |

## stock

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/stock/adjustments` | `stock.read` | `listStockAdjustments` | Adjustment requests |
| POST | `/stock/adjustments` | `stock.adjust.request` | `requestStockAdjustment` | Request a stock adjustment |
| GET | `/stock/adjustments/{id}` | `stock.read` | `getStockAdjustment` | One adjustment request |
| POST | `/stock/adjustments/{id}/approve` | `stock.adjust.approve` | `approveStockAdjustment` | Approve and post the movement |
| POST | `/stock/adjustments/{id}/reject` | `stock.adjust.approve` | `rejectStockAdjustment` | Reject with a reason |
| GET | `/stock/balances` | `stock.read` | `listStockBalances` | Stock on hand, reserved and available |
| GET | `/stock/counts` | `stock.read` | `listStockCounts` | Cycle counts |
| POST | `/stock/counts` | `stock.adjust.request` | `startStockCount` | Start a count |
| GET | `/stock/counts/{id}` | `stock.read` | `getStockCount` | Count with lines |
| PUT | `/stock/counts/{id}/lines` | `stock.adjust.request` | `replaceStockCountLines` | Replace counted lines while DRAFT |
| POST | `/stock/counts/{id}/submit` | `stock.adjust.request` | `submitStockCount` | Submit: variances become adjustment requests |
| GET | `/stock/movements` | `stock.read` | `listStockMovements` | Stock ledger |
| POST | `/stock/receipts` | `stock.receive` | `createStockReceipt` | Goods receipt |
| GET | `/stock/receipts/{receiptId}` | `stock.read` | `getStockReceipt` | Movements of one receipt |

## orders

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/orders` | `orders.read` | `listOrders` | List orders (scoped to the caller) |
| POST | `/orders` | `orders.create` | `createOrder` | Create a DRAFT order (or create and submit) |
| GET | `/orders/{id}` | `orders.read` | `getOrder` | Order with lines, totals, hold reasons and allowed actions |
| PATCH | `/orders/{id}` | `orders.create` | `updateOrder` | Edit a DRAFT or ON_HOLD order |
| POST | `/orders/{id}/approve` | `orders.approve` | `approveOrder` | Approve an ON_HOLD order |
| POST | `/orders/{id}/cancel` | `orders.create` | `cancelOrder` | Cancel (reason required from ACCEPTED onwards) |
| GET | `/orders/{id}/history` | `orders.read` | `getOrderHistory` | Status history |
| POST | `/orders/{id}/reject` | `orders.approve` | `rejectOrder` | Reject with a reason |
| POST | `/orders/{id}/reschedule` | `orders.reschedule` | `rescheduleOrder` | DELIVERY_FAILED to PACKED once the trip is checked in; re-reserves stock |
| POST | `/orders/{id}/submit` | `orders.create` | `submitOrder` | Submit: ACCEPTED or ON_HOLD |

## receivables

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/payments` | `receivables.read` | `listPayments` | List payments (a sales rep sees their own routes) |
| POST | `/payments` | `payments.record` | `recordPayment` | The accountant records a payment; it is verified at once and posts to the ledger |
| POST | `/payments/collections` | `payments.collect` | `collectPayment` | A driver or sales rep records a cash or cheque collection; waits for verification |
| GET | `/payments/{id}` | `receivables.read` | `getPayment` | Payment |
| POST | `/payments/{id}/reject` | `payments.verify` | `rejectPayment` | PENDING_VERIFICATION to REJECTED; no ledger effect |
| POST | `/payments/{id}/verify` | `payments.verify` | `verifyPayment` | PENDING_VERIFICATION to VERIFIED; posts the ledger entry; the verifier must differ from the collector |
| GET | `/receivables/adjustments` | `receivables.read` | `listReceivableAdjustments` | List balance adjustment requests |
| POST | `/receivables/adjustments` | `receivables.adjust` | `requestReceivableAdjustment` | Ask for a signed correction of a retailer balance; needs approval by someone else |
| POST | `/receivables/adjustments/{id}/approve` | `receivables.adjust.approve` | `approveReceivableAdjustment` | PENDING to APPROVED; posts an ADJUSTMENT ledger entry. The requester cannot approve their own request unless they are the only person who can approve (then it is flagged selfApproved) |
| POST | `/receivables/adjustments/{id}/reject` | `receivables.adjust.approve` | `rejectReceivableAdjustment` | PENDING to REJECTED; no ledger effect |
| GET | `/receivables/balances` | `receivables.read` | `listReceivableBalances` | Running balance per retailer |
| GET | `/receivables/balances/{retailerId}` | `receivables.read` | `getReceivableBalance` | Balance of one retailer |
| GET | `/receivables/entries` | `receivables.read` | `listReceivableEntries` | Append-only receivables ledger |
| GET | `/retailers/{id}/statement` | `receivables.read` | `getRetailerStatement` | Statement with opening balance, entries with running balance and closing balance |

## retailers

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/retailers/{id}/users` | `retailers.read` | `listRetailerPortalUsers` | Portal users and open invitations of a retailer |
| POST | `/retailers/{id}/users` | `retailers.manage` | `inviteRetailerPortalUser` | Invite a portal user by phone (SMS link) |
| POST | `/retailers/{id}/users/{userId}/deactivate` | `retailers.manage` | `deactivateRetailerPortalUser` | Disable a portal user and revoke sessions |

## fulfilment

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/deliveries` | `trips.read` | `listDeliveries` | List deliveries (a driver sees their own trips) |
| POST | `/deliveries/sync` | `deliveries.perform` | `syncDeliveries` | Offline batch of up to 100 delivery actions, each with its own idempotency key |
| GET | `/deliveries/{id}` | `trips.read` | `getDelivery` | Delivery with its lines |
| POST | `/deliveries/{id}/confirm` | `deliveries.perform` | `confirmDelivery` | Confirm delivered quantities; posts the INVOICE |
| POST | `/deliveries/{id}/fail` | `deliveries.perform` | `failDelivery` | Record a failed stop; the order becomes DELIVERY_FAILED |
| POST | `/deliveries/{id}/returns` | `deliveries.perform` | `recordDeliveryReturn` | Record goods the retailer hands back at the door |
| GET | `/delivery-trips` | `trips.read` | `listDeliveryTrips` | List trips (a driver sees their own) |
| POST | `/delivery-trips` | `trips.manage` | `createDeliveryTrip` | Plan a trip from PACKED orders of one route |
| GET | `/delivery-trips/{id}` | `trips.read` | `getDeliveryTrip` | Trip with its stops, retailer addresses and lines |
| PATCH | `/delivery-trips/{id}` | `trips.manage` | `updateDeliveryTrip` | Change driver, vehicle note or date while PLANNED |
| POST | `/delivery-trips/{id}/cancel` | `trips.manage` | `cancelDeliveryTrip` | Cancel a PLANNED trip; its orders stay PACKED |
| POST | `/delivery-trips/{id}/check-in` | `trips.manage` | `checkInTrip` | Count returned goods and decide collected returns: RETURNED to CLOSED |
| GET | `/delivery-trips/{id}/check-in-sheet` | `trips.manage` | `getTripCheckInSheet` | What should come back, what was counted, and the returns collected on the trip |
| POST | `/delivery-trips/{id}/dispatch` | `trips.manage` | `dispatchDeliveryTrip` | PLANNED to DISPATCHED: all orders DISPATCHED and DISPATCH movements posted (all or nothing) |
| POST | `/delivery-trips/{id}/mark-returned` | `deliveries.perform` | `markTripReturned` | Back at the warehouse: DISPATCHED to RETURNED |
| PUT | `/delivery-trips/{id}/orders` | `trips.manage` | `replaceTripOrders` | Replace the order set while PLANNED |
| GET | `/pick-tasks` | `picking.perform` | `listPickTasks` | Warehouse work queue, oldest first |
| GET | `/pick-tasks/{id}` | `picking.perform` | `getPickTask` | Pick task with its lines |
| PUT | `/pick-tasks/{id}/assignee` | `picking.assign` | `assignPickTask` | Assign a pick task to warehouse staff |
| POST | `/pick-tasks/{id}/complete` | `picking.perform` | `completePickTask` | Confirm picked and packed: short quantities are released, order PACKED |
| POST | `/pick-tasks/{id}/lines/{lineId}/pick` | `picking.perform` | `recordPick` | Record the picked quantity of a line (repeatable until complete, last write wins) |
| POST | `/pick-tasks/{id}/start` | `picking.perform` | `startPickTask` | Start picking: task IN_PROGRESS, order PICKING, self-assigns if unassigned |

## returns

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/returns` | `orders.read` | `listReturns` | List returns |
| POST | `/returns` | `returns.request` | `createReturn` | Record a return for a delivered order |
| GET | `/returns/{id}` | `orders.read` | `getReturn` | Return with its lines |
| POST | `/returns/{id}/approve` | `returns.approve` | `approveReturn` | REQUESTED to APPROVED; no ledger effect yet |
| POST | `/returns/{id}/receive` | `returns.receive` | `receiveReturn` | APPROVED to RECEIVED: stock back, damaged write-off, CREDIT_NOTE |
| POST | `/returns/{id}/reject` | `returns.approve` | `rejectReturn` | REQUESTED to REJECTED with a reason |

## reporting

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/audit-log` | `audit.read` | `listAuditLog` | Audit trail, newest first |
| GET | `/dashboard/summary` | `dashboard.read` | `getDashboardSummary` | Today's orders, pending work, low stock and receivables totals; cached for 60 seconds |
| GET | `/discrepancies` | `discrepancies.read` | `listDiscrepancies` | List discrepancies |
| GET | `/discrepancies/{id}` | `discrepancies.read` | `getDiscrepancy` | Discrepancy |
| POST | `/discrepancies/{id}/resolve` | `discrepancies.resolve` | `resolveDiscrepancy` | OPEN to RESOLVED with a resolution and note; stock corrections go through adjustments |
| GET | `/exports` | `authenticated` | `listExports` | The caller's own export jobs |
| GET | `/exports/{id}` | `authenticated` | `getExport` | Export job status and download link; 410 after 7 days |
| GET | `/exports/{id}/download` | `authenticated` | `downloadExport` | The CSV file of a completed export |
| POST | `/exports/{type}` | `authenticated` | `createExport` | Start a CSV export; needs the read permission of the data |

## notifications

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/notifications` | `authenticated` | `listNotifications` | The caller's own notifications in their language |
| POST | `/notifications/read-all` | `authenticated` | `markAllNotificationsRead` | Mark every notification read |
| GET | `/notifications/unread-count` | `authenticated` | `getUnreadNotificationCount` | Number of unread notifications |
| POST | `/notifications/{id}/read` | `authenticated` | `markNotificationRead` | Mark one notification read |

## onboarding

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/onboarding` | `settings.read` | `getOnboardingChecklist` | Setup checklist and go-live status |
| POST | `/onboarding/go-live` | `settings.manage` | `goLive` | Set the go-live date once every required step is done; opening imports close from that date |

## portal

| Method | Path | Permission | operationId | Summary |
|---|---|---|---|---|
| GET | `/portal/account` | `portal.account.read` | `getPortalAccount` | Balance, credit limit, available credit and recent entries; 404 when the distributor hides balances (D38) |
| GET | `/portal/account/statement` | `portal.account.read` | `getPortalStatement` | Own statement with running balance; from and to default to the last 30 days; 404 when balances are hidden |
| DELETE | `/portal/cart` | `portal.cart.manage` | `clearPortalCart` | Empty the cart |
| GET | `/portal/cart` | `portal.cart.manage` | `getPortalCart` | The server-side cart, priced like an order, with the free goods preview (version 0 when there is none) |
| PUT | `/portal/cart` | `portal.cart.manage` | `replacePortalCart` | Replace all cart items; an empty list empties the cart. 412 CART_VERSION_CONFLICT when the version is stale |
| GET | `/portal/catalogue` | `portal.catalogue.read` | `getPortalCatalogue` | Active products priced for the signed-in retailer, with active schemes and a stock hint (never quantities); ETag, private 60 s cache |
| GET | `/portal/catalogue/categories` | `portal.catalogue.read` | `listPortalCategories` | Active category tree (two levels) |
| GET | `/portal/invoices` | `portal.account.read` | `listPortalInvoices` | Delivery invoices (INVOICE ledger entries), newest first; 404 when balances are hidden |
| GET | `/portal/notifications` | `authenticated` | `listPortalNotifications` | The signed-in retailer user's own notifications in their language |
| GET | `/portal/orders` | `portal.orders.read` | `listPortalOrders` | Own orders, newest first |
| POST | `/portal/orders` | `portal.orders.create` | `placePortalOrder` | Place the current cart: creates and submits an order with source PORTAL; 422 CART_EMPTY, 412 CART_VERSION_CONFLICT, 422 STOCK_INSUFFICIENT (unless reduceToAvailable) |
| GET | `/portal/orders/{id}` | `portal.orders.read` | `getPortalOrder` | Own order with timeline and delivery; no hold reasons, discount-cap or credit detail (ON_HOLD reads as under review) |
| POST | `/portal/orders/{id}/cancel` | `portal.orders.create` | `cancelPortalOrder` | Cancel an order that is still under review (409 ORDER_INVALID_TRANSITION otherwise) |
| POST | `/portal/orders/{id}/reorder` | `portal.cart.manage` | `reorderPortalOrder` | Copy the paid lines of an own order into the cart at current prices (quantities add up) |
| GET | `/portal/payments` | `portal.account.read` | `listPortalPayments` | Own payments, including those waiting for verification |
| POST | `/portal/payments` | `portal.payments.submit` | `submitPortalPayment` | Submit a payment reference; it waits as PENDING_VERIFICATION and posts nothing until the Accountant verifies it |
| GET | `/portal/returns` | `portal.returns.request` | `listPortalReturns` | Own returns |
| POST | `/portal/returns` | `portal.returns.request` | `createPortalReturn` | Request a return for an own delivered order within returnWindowDays of delivery (422 RETURN_WINDOW_EXPIRED otherwise) |

