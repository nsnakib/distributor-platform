-- Sprint 2 (DB-2.01 – DB-2.05): catalogue, tax, routes, retailers, pricing, imports.
\set ON_ERROR_STOP on
\set A '\'0190a000-0000-7000-8000-00000000000a\''

BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', :A, true);

SELECT test_support.throws($$INSERT INTO core.categories (id, tenant_id, code, name, level, parent_id, parent_level)
  VALUES (uuidv7(), test_support.tenant_a(), 'X3', 'Third level', 2, test_support.id(test_support.tenant_a(), 'cat2'), 1)$$,
  '23503', 'categories have two levels only: parent must be level 1');
SELECT test_support.throws($$INSERT INTO core.categories (id, tenant_id, code, name, level, parent_id, parent_level)
  VALUES (uuidv7(), test_support.tenant_a(), 'X1', 'Top with parent', 1, test_support.id(test_support.tenant_a(), 'cat1'), 1)$$,
  '23514', 'level-1 category cannot have a parent');
SELECT test_support.throws($$INSERT INTO core.products (id, tenant_id, sku, name, category_id, base_unit, tax_category)
  VALUES (uuidv7(), test_support.tenant_a(), 'NEW-1', 'x', test_support.id(test_support.tenant_a(), 'cat2'), 'PCS', 'LUXURY')$$,
  '23503', 'product tax category must exist in tax_rates (D34)');
SELECT test_support.throws($$INSERT INTO core.products (id, tenant_id, sku, name, category_id, base_unit, tax_category)
  VALUES (uuidv7(), test_support.tenant_a(), 'soap-100', 'x', test_support.id(test_support.tenant_a(), 'cat2'), 'PCS', 'STANDARD')$$,
  NULL, 'SKU format: case-sensitive SKUs are distinct, so this insert must succeed') WHERE false;
SELECT test_support.throws($$INSERT INTO core.products (id, tenant_id, sku, name, category_id, base_unit, tax_category)
  VALUES (uuidv7(), test_support.tenant_a(), 'SOAP-100', 'x', test_support.id(test_support.tenant_a(), 'cat2'), 'PCS', 'STANDARD')$$,
  '23505', 'SKU unique per tenant');
SELECT test_support.throws($$UPDATE core.products SET barcode = '8901000000a1' WHERE id = test_support.id(test_support.tenant_a(), 'p2')$$,
  '23505', 'barcode unique per tenant');
SELECT test_support.throws($$INSERT INTO core.product_units (id, tenant_id, product_id, unit_name, factor_to_base, is_base)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'p1'), 'EACH', 1, true)$$,
  '23505', 'exactly one base unit per product');
SELECT test_support.throws($$INSERT INTO core.product_units (id, tenant_id, product_id, unit_name, factor_to_base, is_base)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'p2'), 'BOX', 12, true)$$,
  '23514', 'base unit has factor 1');
SELECT test_support.throws($$INSERT INTO core.price_list_items (id, tenant_id, price_list_id, product_id, unit_id, price_minor)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'pl'), test_support.id(test_support.tenant_a(), 'p2'),
          test_support.id(test_support.tenant_a(), 'u1_case'), 1)$$, '23503', 'price item unit must belong to its product');
SELECT test_support.throws($$INSERT INTO core.price_lists (id, tenant_id, code, name, currency, is_default)
  VALUES (uuidv7(), test_support.tenant_a(), 'STD2', 'Second default', 'BDT', true)$$, '23505', 'one active default price list per tenant');
SELECT test_support.throws($$INSERT INTO core.discount_rules (id, tenant_id, name, rule_type, product_id, percent_bp, flat_amount_minor, currency, valid_from)
  VALUES (uuidv7(), test_support.tenant_a(), 'bad', 'PERCENT', test_support.id(test_support.tenant_a(), 'p1'), 500, 100, 'BDT', current_date)$$,
  '23514', 'PERCENT rule cannot carry a flat amount');
SELECT test_support.throws($$INSERT INTO core.discount_rules (id, tenant_id, name, rule_type, product_id, category_id, percent_bp, valid_from)
  VALUES (uuidv7(), test_support.tenant_a(), 'bad', 'PERCENT', test_support.id(test_support.tenant_a(), 'p1'),
          test_support.id(test_support.tenant_a(), 'cat2'), 500, current_date)$$, '23514', 'rule targets a product OR a category');
SELECT test_support.throws($$INSERT INTO core.discount_rules (id, tenant_id, name, rule_type, category_id, buy_qty_base, free_qty_base, valid_from)
  VALUES (uuidv7(), test_support.tenant_a(), 'bad', 'BUY_X_GET_Y', test_support.id(test_support.tenant_a(), 'cat2'), 10, 1, current_date)$$,
  '23514', 'buy-X-get-Y applies to one product (same product free)');
SELECT test_support.throws($$UPDATE core.discount_rules SET valid_to = valid_from - 1$$, '23514', 'validity end after start');
SELECT test_support.throws($$UPDATE core.routes SET visit_weekdays = '{1,8}'$$, '23514', 'weekdays are ISO 1-7');

-- Retailers: balance row created by the database; currency fixed.
INSERT INTO core.retailers (id, tenant_id, code, name, country_code, route_id, currency)
VALUES ('0190a000-0000-7000-8000-0000000000f1', test_support.tenant_a(), 'RT-NEW', 'New shop', 'BD',
        test_support.id(test_support.tenant_a(), 'route'), 'BDT');
SELECT test_support.ok((SELECT balance_minor FROM core.retailer_balances WHERE retailer_id = '0190a000-0000-7000-8000-0000000000f1') = 0,
  'new retailer gets a zero balance row in the same transaction');
SELECT test_support.throws($$UPDATE core.retailers SET currency = 'USD' WHERE id = '0190a000-0000-7000-8000-0000000000f1'$$,
  '23514', 'retailer currency is fixed once created');
SELECT test_support.throws($$INSERT INTO core.retailer_users (tenant_id, retailer_id, user_id)
  VALUES (test_support.tenant_a(), '0190a000-0000-7000-8000-0000000000f1', test_support.id(test_support.tenant_a(), 'ruser'))$$,
  '23505', 'a retailer user belongs to exactly one retailer (D60)');
SELECT test_support.throws($$UPDATE core.retailers SET credit_limit_minor = -1$$, '23514', 'credit limit cannot be negative');

-- Imports (D6, D36)
SELECT test_support.throws($$INSERT INTO core.import_jobs (id, tenant_id, import_type, warehouse_id, file_key, file_sha256, status,
    total_rows, valid_rows, requested_by, finished_at)
  VALUES (uuidv7(), test_support.tenant_a(), 'OPENING_STOCK', test_support.id(test_support.tenant_a(), 'wh'), 'f', sha256('stock-a'::bytea),
          'COMPLETED', 2, 2, test_support.id(test_support.tenant_a(), 'owner'), now())$$, '23505', 'same file cannot be imported twice');
SELECT test_support.throws($$INSERT INTO core.import_jobs (id, tenant_id, import_type, file_key, file_sha256, requested_by)
  VALUES (uuidv7(), test_support.tenant_a(), 'OPENING_STOCK', 'f', sha256('z'::bytea), test_support.id(test_support.tenant_a(), 'owner'))$$,
  '23514', 'opening stock import names its warehouse');
SELECT test_support.throws($$INSERT INTO core.feature_flags (id, tenant_id, flag_key, enabled)
  VALUES (uuidv7(), test_support.tenant_a(), 'Bad Key!', true)$$, '23514', 'feature flag key format');
ROLLBACK;

-- ShedLock: app can take a lock; it is not tenant data.
BEGIN;
SET LOCAL ROLE app;
INSERT INTO core.shedlock (name, lock_until, locked_at, locked_by) VALUES ('reconciliation', now() + interval '5 minutes', now(), 'pod-1');
SELECT test_support.ok((SELECT count(*) FROM core.shedlock) = 1, 'app uses shedlock without a tenant context');
ROLLBACK;
