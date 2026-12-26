package com.distributor.platform.common.jobs;

import com.distributor.platform.common.tenant.TenantContext;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Background work per tenant (D13, ADR 0014, BE-1.07): one tenant per transaction, tenant context
 * set exactly like a request, audit actor "system:<job>". A failing tenant is logged and skipped;
 * it never stops the other tenants.
 */
@Component
public class TenantJobRunner {

  private static final Logger LOG = LoggerFactory.getLogger(TenantJobRunner.class);

  /** Outcome of a run over all tenants. */
  public record Result(int succeeded, List<UUID> failed) {}

  private final JdbcClient jdbc;
  private final TransactionTemplate transactions;

  public TenantJobRunner(JdbcClient jdbc, PlatformTransactionManager transactionManager) {
    this.jdbc = jdbc;
    this.transactions = new TransactionTemplate(transactionManager);
  }

  /** Runs the work for every ACTIVE or SUSPENDED tenant of this cell. */
  public Result forEachTenant(String jobName, Consumer<UUID> work) {
    List<UUID> tenants =
        jdbc.sql("SELECT id FROM core.list_tenants_for_jobs()")
            .query((rs, i) -> java.util.Objects.requireNonNull(rs.getObject(1, UUID.class)))
            .list();
    int succeeded = 0;
    List<UUID> failed = new java.util.ArrayList<>();
    for (UUID tenant : tenants) {
      try {
        runForTenant(jobName, tenant, work);
        succeeded++;
      } catch (RuntimeException e) {
        LOG.error("Job {} failed for tenant {}", jobName, tenant, e);
        failed.add(tenant);
      }
    }
    LOG.info("Job {} finished: {} tenants ok, {} failed", jobName, succeeded, failed.size());
    return new Result(succeeded, List.copyOf(failed));
  }

  /** Runs the work for one tenant in its own transaction. */
  public void runForTenant(String jobName, UUID tenantId, Consumer<UUID> work) {
    TenantContext.Values values =
        new TenantContext.Values(tenantId, null, "job:" + jobName, "system:" + jobName);
    TenantContext.callAs(
        values,
        () -> {
          transactions.executeWithoutResult(status -> work.accept(tenantId));
          return null;
        });
  }
}
