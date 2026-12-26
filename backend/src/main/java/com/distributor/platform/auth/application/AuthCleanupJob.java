package com.distributor.platform.auth.application;

import com.distributor.platform.common.jobs.TenantJobRunner;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Nightly removal of spent authentication records, tenant by tenant through TenantJobRunner
 * (BE-1.07): OTP challenges after 2 days (the daily send limits look back 24 hours), password reset
 * tokens after 7 days, and refresh-token families whose every token expired 30 days ago.
 */
@Component
public class AuthCleanupJob {

  static final String NAME = "auth-cleanup";

  private final TenantJobRunner runner;
  private final JdbcClient jdbc;

  public AuthCleanupJob(TenantJobRunner runner, JdbcClient jdbc) {
    this.runner = runner;
    this.jdbc = jdbc;
  }

  @Scheduled(cron = "${app.jobs.auth-cleanup-cron:0 30 2 * * *}", zone = "UTC")
  @SchedulerLock(name = NAME, lockAtMostFor = "PT30M", lockAtLeastFor = "PT1M")
  public void run() {
    runner.forEachTenant(NAME, tenant -> cleanTenant());
  }

  /** One tenant's cleanup; RLS limits every statement to the current tenant. */
  void cleanTenant() {
    jdbc.sql("DELETE FROM core.otp_challenges WHERE expires_at < now() - interval '2 days'")
        .update();
    jdbc.sql("DELETE FROM core.password_reset_tokens WHERE expires_at < now() - interval '7 days'")
        .update();
    jdbc.sql(
            "DELETE FROM core.refresh_tokens WHERE family_id IN (SELECT family_id FROM core.refresh_tokens"
                + " GROUP BY family_id HAVING max(expires_at) < now() - interval '30 days')")
        .update();
  }
}
