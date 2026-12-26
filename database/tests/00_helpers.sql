-- Shared test helpers, installed in schema test_support of the throwaway test database.
-- Every test file runs as the postgres superuser and switches to the role it tests with SET ROLE.
\set ON_ERROR_STOP on

CREATE SCHEMA IF NOT EXISTS test_support;
GRANT USAGE ON SCHEMA test_support TO PUBLIC;

-- Raise with a message unless cond is true.
CREATE OR REPLACE FUNCTION test_support.ok(cond boolean, msg text) RETURNS void
  LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', msg; END IF;
  RAISE NOTICE 'ok - %', msg;
END $$;

-- Assert that a statement fails with the given SQLSTATE (or any error when state is NULL).
CREATE OR REPLACE FUNCTION test_support.throws(stmt text, state text, msg text) RETURNS void
  LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    IF state IS NULL OR SQLSTATE = state THEN
      RAISE NOTICE 'ok - % (% %)', msg, SQLSTATE, SQLERRM;
      RETURN;
    END IF;
    RAISE EXCEPTION 'FAIL: % — expected SQLSTATE %, got % (%)', msg, state, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'FAIL: % — statement succeeded but should have failed: %', msg, stmt;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test_support TO PUBLIC;

-- Fixed ids used by all tests: tenant A and tenant B.
CREATE OR REPLACE FUNCTION test_support.tenant_a() RETURNS uuid LANGUAGE sql IMMUTABLE
  AS $$ SELECT '0190a000-0000-7000-8000-00000000000a'::uuid $$;
CREATE OR REPLACE FUNCTION test_support.tenant_b() RETURNS uuid LANGUAGE sql IMMUTABLE
  AS $$ SELECT '0190a000-0000-7000-8000-00000000000b'::uuid $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test_support TO PUBLIC;
