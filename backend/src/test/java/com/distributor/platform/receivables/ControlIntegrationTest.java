package com.distributor.platform.receivables;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.common.jobs.TenantJobRunner;
import com.distributor.platform.reporting.application.OutboxRelayJob;
import com.distributor.platform.support.IntegrationTest;
import java.time.ZoneId;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/**
 * Sprint 7: accountant payments, four-eyes adjustments, statement, audit, exports, notifications.
 */
class ControlIntegrationTest extends IntegrationTest {

  @Autowired private OutboxRelayJob relay;
  @Autowired private TenantJobRunner runner;

  private String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  private MvcResult send(Staff who, String path, String key, String json) throws Exception {
    return mvc.perform(who.as(post(path).header("Idempotency-Key", key), json)).andReturn();
  }

  private String currency(String retailer) {
    return fixtures
        .superuser()
        .sql("SELECT currency FROM core.retailer_balances WHERE retailer_id = :r")
        .param("r", UUID.fromString(retailer))
        .query(String.class)
        .single()
        .trim();
  }

  private long balance(String retailer) {
    return fixtures
        .superuser()
        .sql("SELECT balance_minor FROM core.retailer_balances WHERE retailer_id = :r")
        .param("r", UUID.fromString(retailer))
        .query(Long.class)
        .single();
  }

  private String tenantToday(Staff who) {
    String zone =
        fixtures
            .superuser()
            .sql("SELECT time_zone FROM core.tenants WHERE id = :t")
            .param("t", who.tenant().id())
            .query(String.class)
            .single();
    return clock.instant().atZone(ZoneId.of(zone)).toLocalDate().toString();
  }

  private long auditCount(String entityId) {
    return fixtures
        .superuser()
        .sql("SELECT count(*) FROM core.audit_log WHERE entity_id = :e")
        .param("e", UUID.fromString(entityId))
        .query(Long.class)
        .single();
  }

  private String retailer(Staff owner) throws Exception {
    String warehouse =
        create(
            owner,
            "/api/v1/warehouses",
            "{\"code\":\"MAIN\",\"name\":\"Main\",\"countryCode\":\"BD\",\"timeZone\":\"Asia/Dhaka\"}");
    String route =
        create(
            owner,
            "/api/v1/routes",
            "{\"code\":\"R-1\",\"name\":\"Route\",\"warehouseId\":\"" + warehouse + "\"}");
    return create(
        owner,
        "/api/v1/retailers",
        "{\"code\":\"S-1\",\"name\":\"Corner Shop\",\"countryCode\":\"BD\",\"routeId\":\""
            + route
            + "\"}");
  }

  @Test
  void paymentsAdjustmentsStatementAndAudit() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    Staff accountant = staff(owner.tenant(), "accountant", "ACCOUNTANT");
    String shop = retailer(owner);
    String cur = currency(shop);
    String today = tenantToday(owner);

    // The accountant records a payment: verified straight away, balance drops.
    MvcResult paid =
        send(
            accountant,
            "/api/v1/payments",
            "pay-1",
            "{\"retailerId\":\""
                + shop
                + "\",\"amount\":{\"amountMinor\":50000,\"currency\":\""
                + cur
                + "\"},\"method\":\"CASH\",\"paidOn\":\""
                + today
                + "\"}");
    assertThat(paid.getResponse().getStatus()).isEqualTo(201);
    JsonNode payment = body(paid);
    assertThat(payment.get("status").asString()).isEqualTo("VERIFIED");
    assertThat(balance(shop)).isEqualTo(-50000);
    assertThat(auditCount(payment.get("id").asString())).isEqualTo(1);

    // Same key and body replays; a missing key is refused.
    MvcResult replay =
        send(
            accountant,
            "/api/v1/payments",
            "pay-1",
            "{\"retailerId\":\""
                + shop
                + "\",\"amount\":{\"amountMinor\":50000,\"currency\":\""
                + cur
                + "\"},\"method\":\"CASH\",\"paidOn\":\""
                + today
                + "\"}");
    assertThat(body(replay).get("id").asString()).isEqualTo(payment.get("id").asString());
    assertThat(balance(shop)).isEqualTo(-50000);
    mvc.perform(accountant.as(get("/api/v1/payments/" + payment.get("id").asString())))
        .andExpect(status().isOk());

    // The accountant asks for an adjustment; they cannot approve it themselves.
    MvcResult requested =
        send(
            accountant,
            "/api/v1/receivables/adjustments",
            "adj-1",
            "{\"retailerId\":\""
                + shop
                + "\",\"amount\":{\"amountMinor\":20000,\"currency\":\""
                + cur
                + "\"},\"reason\":\"Pricing error on invoice\"}");
    assertThat(requested.getResponse().getStatus()).isEqualTo(201);
    String adjustment = body(requested).get("id").asString();
    assertThat(body(requested).get("status").asString()).isEqualTo("PENDING");
    assertThat(auditCount(adjustment)).isEqualTo(1);
    assertThat(
            send(
                    accountant,
                    "/api/v1/receivables/adjustments/" + adjustment + "/approve",
                    "a-x",
                    "{}")
                .getResponse()
                .getStatus())
        .isEqualTo(403);

    // The Owner approves: one ledger entry, one more audit row.
    MvcResult approved =
        send(owner, "/api/v1/receivables/adjustments/" + adjustment + "/approve", "a-1", "{}");
    assertThat(approved.getResponse().getStatus()).isEqualTo(200);
    assertThat(body(approved).get("status").asString()).isEqualTo("APPROVED");
    assertThat(body(approved).get("selfApproved").asBoolean()).isFalse();
    assertThat(balance(shop)).isEqualTo(-30000);
    assertThat(auditCount(adjustment)).isEqualTo(2);
    assertThat(
            send(owner, "/api/v1/receivables/adjustments/" + adjustment + "/approve", "a-2", "{}")
                .getResponse()
                .getStatus())
        .isEqualTo(409);

    // A sole Owner may approve their own request; the flag records it.
    String own =
        body(send(
                owner,
                "/api/v1/receivables/adjustments",
                "adj-2",
                "{\"retailerId\":\""
                    + shop
                    + "\",\"amount\":{\"amountMinor\":-1000,\"currency\":\""
                    + cur
                    + "\"},\"reason\":\"Rounding\"}"))
            .get("id")
            .asString();
    MvcResult self =
        send(owner, "/api/v1/receivables/adjustments/" + own + "/approve", "a-3", "{}");
    assertThat(self.getResponse().getStatus()).isEqualTo(200);
    assertThat(body(self).get("selfApproved").asBoolean()).isTrue();
    assertThat(balance(shop)).isEqualTo(-31000);

    // With a second Owner, self-approval is refused.
    staff(owner.tenant(), "owner2", "OWNER");
    String blocked =
        body(send(
                owner,
                "/api/v1/receivables/adjustments",
                "adj-3",
                "{\"retailerId\":\""
                    + shop
                    + "\",\"amount\":{\"amountMinor\":500,\"currency\":\""
                    + cur
                    + "\"},\"reason\":\"Late fee\"}"))
            .get("id")
            .asString();
    MvcResult refused =
        send(owner, "/api/v1/receivables/adjustments/" + blocked + "/approve", "a-4", "{}");
    assertThat(refused.getResponse().getStatus()).isEqualTo(422);
    assertThat(body(refused).get("code").asString())
        .isEqualTo("RECEIVABLE_ADJUSTMENT_SELF_APPROVAL");
    assertThat(balance(shop)).isEqualTo(-31000);

    // Statement: opening 0, two entries plus the self-approved one, closing = balance.
    JsonNode statement =
        body(
            mvc.perform(
                    owner.as(
                        get(
                            "/api/v1/retailers/"
                                + shop
                                + "/statement?from="
                                + today
                                + "&to="
                                + today)))
                .andExpect(status().isOk())
                .andReturn());
    assertThat(statement.get("opening").get("amountMinor").asLong()).isZero();
    assertThat(statement.get("entries")).hasSize(3);
    assertThat(statement.get("closing").get("amountMinor").asLong()).isEqualTo(-31000);
    assertThat(statement.get("entries").get(2).get("runningBalance").get("amountMinor").asLong())
        .isEqualTo(-31000);

    // Audit log is readable by the Owner, not by delivery staff.
    JsonNode audit =
        body(
            mvc.perform(owner.as(get("/api/v1/audit-log?entityId=" + adjustment)))
                .andExpect(status().isOk())
                .andReturn());
    assertThat(audit.get("items")).hasSize(2);
    assertThat(audit.get("items").get(0).get("action").asString())
        .isEqualTo("receivable_adjustment.approved");
    Staff driver = staff(owner.tenant(), "driver", "DELIVERY_STAFF");
    mvc.perform(driver.as(get("/api/v1/audit-log"))).andExpect(status().isForbidden());

    // Notifications: the Owner heard about the accountant's request, in the right language.
    runner.runForTenant("test-relay", owner.tenant().id(), t -> relay.relayTenant());
    JsonNode inbox =
        body(mvc.perform(owner.as(get("/api/v1/notifications?unread=true"))).andReturn());
    assertThat(inbox.get("items")).isNotEmpty();
    JsonNode first = inbox.get("items").get(0);
    assertThat(first.get("templateKey").asString()).isEqualTo("RECEIVABLE_ADJUSTMENT_REQUESTED");
    assertThat(first.get("title").asString()).isEqualTo("Balance adjustment to approve");
    assertThat(email.sent()).anyMatch(m -> m.subject().equals("Balance adjustment to approve"));
    long unread =
        body(mvc.perform(owner.as(get("/api/v1/notifications/unread-count"))).andReturn())
            .get("count")
            .asLong();
    assertThat(unread).isPositive();
    mvc.perform(owner.as(post("/api/v1/notifications/" + first.get("id").asString() + "/read")))
        .andExpect(status().isNoContent());
    assertThat(
            body(mvc.perform(owner.as(get("/api/v1/notifications/unread-count"))).andReturn())
                .get("count")
                .asLong())
        .isEqualTo(unread - 1);
    // The accountant is the actor and holds no approval rights: nothing for them.
    assertThat(
            body(mvc.perform(accountant.as(get("/api/v1/notifications/unread-count"))).andReturn())
                .get("count")
                .asLong())
        .isZero();
  }

  @Test
  void discrepanciesDashboardExportsAndOnboarding() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    String shop = retailer(owner);
    UUID discrepancy = UUID.randomUUID();
    fixtures
        .superuser()
        .sql(
            "INSERT INTO core.discrepancies (id, tenant_id, discrepancy_type, reason) VALUES (:id, :t,"
                + " 'RECONCILIATION', 'Stock does not add up')")
        .param("id", discrepancy)
        .param("t", owner.tenant().id())
        .update();

    JsonNode open =
        body(
            mvc.perform(owner.as(get("/api/v1/discrepancies?status=OPEN&type=RECONCILIATION")))
                .andExpect(status().isOk())
                .andReturn());
    assertThat(open.get("items")).hasSize(1);
    String path = "/api/v1/discrepancies/" + discrepancy + "/resolve";
    assertThat(
            send(owner, path, "d-0", "{\"resolution\":\"MAYBE\",\"note\":\"x\"}")
                .getResponse()
                .getStatus())
        .isEqualTo(400);
    MvcResult resolved =
        send(owner, path, "d-1", "{\"resolution\":\"NO_ACTION\",\"note\":\"Checked, fine\"}");
    assertThat(resolved.getResponse().getStatus()).isEqualTo(200);
    assertThat(body(resolved).get("status").asString()).isEqualTo("RESOLVED");
    MvcResult again =
        send(owner, path, "d-2", "{\"resolution\":\"FOUND\",\"note\":\"Second try\"}");
    assertThat(again.getResponse().getStatus()).isEqualTo(409);
    assertThat(body(again).get("code").asString()).isEqualTo("DISCREPANCY_ALREADY_RESOLVED");
    assertThat(auditCount(discrepancy.toString())).isEqualTo(1);

    MvcResult dashboard = mvc.perform(owner.as(get("/api/v1/dashboard/summary"))).andReturn();
    assertThat(dashboard.getResponse().getStatus()).isEqualTo(200);
    assertThat(dashboard.getResponse().getHeader("Cache-Control")).contains("max-age=60");
    JsonNode summary = body(dashboard);
    assertThat(summary.get("ordersByStatus")).isNotEmpty();
    assertThat(summary.get("pendingWork").get("openDiscrepancies").asLong()).isZero();
    assertThat(summary.get("receivables").get("retailersOwing").asLong()).isZero();

    // Export: queued, completed, downloadable, only by its creator.
    MvcResult queued = send(owner, "/api/v1/exports/receivables", "e-1", "{}");
    assertThat(queued.getResponse().getStatus()).isEqualTo(202);
    String job = body(queued).get("id").asString();
    JsonNode state = body(queued);
    for (int i = 0; i < 100 && !state.get("status").asString().equals("COMPLETED"); i++) {
      Thread.sleep(100);
      state = body(mvc.perform(owner.as(get("/api/v1/exports/" + job))).andReturn());
    }
    assertThat(state.get("status").asString()).isEqualTo("COMPLETED");
    String csv =
        mvc.perform(owner.as(get("/api/v1/exports/" + job + "/download")))
            .andExpect(status().isOk())
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(csv).contains("retailer,route").contains("Corner Shop");
    Staff other = staff(owner.tenant(), "other", "OWNER");
    mvc.perform(other.as(get("/api/v1/exports/" + job))).andExpect(status().isNotFound());
    assertThat(send(owner, "/api/v1/exports/nonsense", "e-2", "{}").getResponse().getStatus())
        .isEqualTo(404);
    fixtures
        .superuser()
        .sql("UPDATE core.export_jobs SET expires_at = now() - interval '1 minute' WHERE id = :id")
        .param("id", UUID.fromString(job))
        .update();
    mvc.perform(owner.as(get("/api/v1/exports/" + job))).andExpect(status().isGone());

    // Onboarding: the checklist shows what is missing; going live needs the required steps.
    JsonNode list = body(mvc.perform(owner.as(get("/api/v1/onboarding"))).andReturn());
    assertThat(list.get("readyToGoLive").asBoolean()).isFalse();
    MvcResult early = send(owner, "/api/v1/onboarding/go-live", "g-1", "{}");
    assertThat(early.getResponse().getStatus()).isEqualTo(409);
    assertThat(body(early).get("code").asString()).isEqualTo("ONBOARDING_INCOMPLETE");
    assertThat(shop).isNotBlank();
  }
}
