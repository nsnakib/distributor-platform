package com.distributor.platform.imports.application;

import com.distributor.platform.common.jobs.TenantJobRunner;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.TenantContext;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * Picks up import jobs that were left QUEUED or VALIDATING when the application stopped. A job
 * applies its whole file in one transaction, so a job that died part-way changed nothing and is
 * safe to run again from the start. Without this a stuck job would also block uploading the same
 * file again (the same file while running is treated as a retry).
 */
@Component
public class ImportRecoveryJob {

  private static final Logger LOG = LoggerFactory.getLogger(ImportRecoveryJob.class);
  static final String NAME = "import-recovery";

  private final TenantJobRunner runner;
  private final JdbcClient jdbc;
  private final ImportRunner imports;
  private final Duration staleAfter;

  public ImportRecoveryJob(
      TenantJobRunner runner,
      JdbcClient jdbc,
      ImportRunner imports,
      @Value("${app.jobs.import-stale-after:PT15M}") Duration staleAfter) {
    this.runner = runner;
    this.jdbc = jdbc;
    this.imports = imports;
    this.staleAfter = staleAfter;
  }

  @Scheduled(
      fixedDelayString = "${app.jobs.import-recovery-delay:PT5M}",
      initialDelayString = "${app.jobs.import-recovery-initial-delay:PT1M}")
  @SchedulerLock(name = NAME, lockAtMostFor = "PT10M", lockAtLeastFor = "PT30S")
  public void run() {
    runner.forEachTenant(NAME, tenant -> requeueTenant(staleAfter));
  }

  /** Requeues this tenant's stale jobs (in the caller's tenant transaction); returns how many. */
  public int requeueTenant(Duration stale) {
    record Stuck(UUID id, ImportType type, UUID requestedBy) {}
    List<Stuck> stuck =
        jdbc.sql(
                "SELECT id, import_type, requested_by FROM core.import_jobs WHERE status IN ('QUEUED','VALIDATING')"
                    + " AND updated_at < now() - make_interval(secs => :secs) ORDER BY created_at FOR UPDATE SKIP LOCKED")
            .param("secs", stale.toSeconds())
            .query((rs, n) ->
                new Stuck(
                    UUID.fromString(rs.getString("id")),
                    ImportType.valueOf(rs.getString("import_type")),
                    UUID.fromString(rs.getString("requested_by"))))
            .list();
    if (stuck.isEmpty()) {
      return 0;
    }
    UUID tenant = TenantContext.requireTenantId();
    for (Stuck job : stuck) {
      jdbc.sql(
              "UPDATE core.import_jobs SET status = 'QUEUED', updated_at = now(), version = version + 1 WHERE id = :id")
          .param("id", job.id())
          .update();
      CurrentUser caller = requester(tenant, job.requestedBy());
      TenantContext.Values context =
          TenantContext.current().orElseThrow().withUser(job.requestedBy());
      LOG.warn("Requeueing import job {} ({}) left unfinished", job.id(), job.type());
      // The runner reads the job in its own transaction, so wait until this one has committed.
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              imports.submit(job.id(), job.type(), context, caller);
            }
          });
    }
    return stuck.size();
  }

  private CurrentUser requester(UUID tenant, UUID userId) {
    List<Role> roles = new ArrayList<>();
    jdbc.sql("SELECT role FROM core.user_roles WHERE user_id = :u")
        .param("u", userId)
        .query((rs, n) -> rs.getString("role"))
        .list()
        .forEach(name -> roles.add(Role.valueOf(name)));
    return new CurrentUser(
        userId, tenant, NAME, roles, Permissions.of(roles), new UUID(0, 0), null);
  }
}
