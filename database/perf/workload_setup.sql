-- DB-9.01: parameters for the mixed pgbench workload, one row per synthetic tenant (k = 1..N).
\set ON_ERROR_STOP on
CREATE SCHEMA IF NOT EXISTS perf;
DROP TABLE IF EXISTS perf.tp;
CREATE TABLE perf.tp AS
SELECT row_number() OVER (ORDER BY t.subdomain)::int AS k, t.id AS tenant,
       (SELECT id FROM core.retailers r WHERE r.tenant_id = t.id ORDER BY code LIMIT 1) AS retailer,
       (SELECT id FROM core.warehouses w WHERE w.tenant_id = t.id ORDER BY code LIMIT 1) AS warehouse,
       (SELECT id FROM core.products p WHERE p.tenant_id = t.id ORDER BY sku LIMIT 1) AS product,
       (SELECT user_id FROM core.route_assignments a WHERE a.tenant_id = t.id LIMIT 1) AS rep
  FROM core.tenants t;
ALTER TABLE perf.tp ADD PRIMARY KEY (k);
GRANT USAGE ON SCHEMA perf TO app;
GRANT SELECT ON perf.tp TO app;
SELECT count(*) AS tenants_in_workload FROM perf.tp;
SELECT pg_stat_statements_reset();
