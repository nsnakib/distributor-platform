package com.distributor.platform.masterdata;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.jobs.TenantJobRunner;
import com.distributor.platform.common.storage.FileStore;
import com.distributor.platform.imports.application.ImportRecoveryJob;
import com.distributor.platform.support.IntegrationTest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

/** An import left QUEUED by a restart is run again, once, and a fresh job is left alone. */
class ImportRecoveryIntegrationTest extends IntegrationTest {

  @Autowired private ImportRecoveryJob job;
  @Autowired private TenantJobRunner runner;
  @Autowired private FileStore files;

  private String insertJob(Staff owner, UUID userId, String ageSql) throws Exception {
    UUID id = Ids.newId();
    UUID tenant = owner.tenant().id();
    String key = "imports/" + tenant + "/" + id + "/categories.csv";
    byte[] content =
        "code,name,parent_code,sort_order\r\nFOOD,Food,,1\r\n".getBytes(StandardCharsets.UTF_8);
    files.put(key, content);
    fixtures
        .superuser()
        .sql(
            "INSERT INTO core.import_jobs (id, tenant_id, import_type, file_key, file_sha256, status, requested_by,"
                + " created_by, updated_by, updated_at) VALUES (:id, :t, 'CATEGORIES', :key, :sha, 'QUEUED', :u,"
                + " :u, :u, now() - "
                + ageSql
                + ")")
        .param("id", id)
        .param("t", tenant)
        .param("key", key)
        .param("sha", MessageDigest.getInstance("SHA-256").digest(content))
        .param("u", userId)
        .update();
    return id.toString();
  }

  private int requeue(Staff owner, Duration stale) {
    AtomicInteger count = new AtomicInteger();
    runner.runForTenant(
        "import-recovery-test", owner.tenant().id(), tenant -> count.set(job.requeueTenant(stale)));
    return count.get();
  }

  @Test
  void staleQueuedJobsRunAgainAndFreshOnesAreLeftAlone() throws Exception {
    var tenant = fixtures.tenant();
    UUID ownerId =
        fixtures.staff(tenant, "owner@" + tenant.slug() + ".test", "staff password 12345", "OWNER");
    Staff owner =
        new Staff(
            tenant,
            login(tenant.staffHost(), "owner@" + tenant.slug() + ".test", "staff password 12345"));
    String stale = insertJob(owner, ownerId, "interval '1 hour'");

    assertThat(requeue(owner, Duration.ofMinutes(15))).isEqualTo(1);
    JsonNode done = null;
    for (int i = 0; i < 100 && done == null; i++) {
      JsonNode current =
          body(
              mvc.perform(owner.as(get("/api/v1/imports/" + stale)))
                  .andExpect(status().isOk())
                  .andReturn());
      if (!current.get("status").asString().equals("QUEUED")
          && !current.get("status").asString().equals("VALIDATING")) {
        done = current;
      } else {
        Thread.sleep(100);
      }
    }
    assertThat(done).as("the job finished").isNotNull();
    assertThat(done.get("status").asString()).isEqualTo("COMPLETED");
    mvc.perform(owner.as(get("/api/v1/categories?q=Food"))).andExpect(status().isOk());

    // A job that just started is not touched.
    fixtures
        .superuser()
        .sql("DELETE FROM core.import_jobs WHERE id = :id")
        .param("id", UUID.fromString(stale))
        .update();
    insertJob(owner, ownerId, "interval '1 second'");
    assertThat(requeue(owner, Duration.ofMinutes(15))).isZero();
  }
}
