-- DB-9.01: top-20 statements by total execution time after the workload.
\pset format aligned
SELECT row_number() OVER (ORDER BY total_exec_time DESC) AS rank, calls,
       round(total_exec_time::numeric, 1) AS total_ms, round(mean_exec_time::numeric, 3) AS mean_ms,
       round(max_exec_time::numeric, 2) AS max_ms,
       round(100.0 * shared_blks_hit / nullif(shared_blks_hit + shared_blks_read, 0), 1) AS hit_pct,
       left(regexp_replace(query, '\s+', ' ', 'g'), 90) AS query
  FROM pg_stat_statements
 WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
   AND NOT (query ILIKE ANY (ARRAY['BEGIN%','COMMIT%','SELECT set_config%','SELECT tenant, retailer%','%pg_stat_statements_reset%']))
 ORDER BY total_exec_time DESC LIMIT 20;
