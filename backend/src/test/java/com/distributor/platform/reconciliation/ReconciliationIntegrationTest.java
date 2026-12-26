package com.distributor.platform.reconciliation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.common.jobs.TenantJobRunner;
import com.distributor.platform.reconciliation.application.ReconciliationJob;
import com.distributor.platform.support.IntegrationTest;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MvcResult;

/** BE-4.05: the nightly check finds drift, opens one discrepancy per problem, and fixes nothing. */
class ReconciliationIntegrationTest extends IntegrationTest {

  @Autowired private ReconciliationJob job;
  @Autowired private TenantJobRunner runner;

  private String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  private int reconcile(Staff owner) {
    AtomicInteger opened = new AtomicInteger();
    runner.runForTenant(
        "reconciliation-test", owner.tenant().id(), tenant -> opened.set(job.reconcileTenant()));
    return opened.get();
  }

  @Test
  void driftOpensOneDiscrepancyAndIsNeverCorrected() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    create(
        owner,
        "/api/v1/tax-rates",
        "{\"categoryCode\":\"STD\",\"name\":\"Standard\",\"rateBps\":1500}");
    String warehouse =
        create(
            owner,
            "/api/v1/warehouses",
            "{\"code\":\"MAIN\",\"name\":\"Main\",\"countryCode\":\"BD\",\"timeZone\":\"Asia/Dhaka\"}");
    String category = create(owner, "/api/v1/categories", "{\"code\":\"C\",\"name\":\"Cat\"}");
    String product =
        create(
            owner,
            "/api/v1/products",
            "{\"sku\":\"P-1\",\"name\":\"Prod\",\"categoryId\":\""
                + category
                + "\",\"baseUnit\":\"PC\",\"taxCategory\":\"STD\"}");
    String unit =
        create(
            owner,
            "/api/v1/products/" + product + "/units",
            "{\"unitName\":\"CASE\",\"factorToBase\":24}");
    mvc.perform(
            owner.as(
                post("/api/v1/stock/receipts").header("Idempotency-Key", "in-1"),
                "{\"warehouseId\":\""
                    + warehouse
                    + "\",\"lines\":[{\"productId\":\""
                    + product
                    + "\",\"unitId\":\""
                    + unit
                    + "\",\"quantity\":2}]}"))
        .andExpect(status().isCreated());
    assertThat(reconcile(owner)).as("clean books").isZero();

    // Someone edits the cache behind the ledger's back.
    fixtures
        .superuser()
        .sql("UPDATE core.stock_balances SET on_hand = on_hand + 5 WHERE tenant_id = :t")
        .param("t", owner.tenant().id())
        .update();
    assertThat(reconcile(owner)).isEqualTo(1);
    assertThat(reconcile(owner)).as("still open: no second discrepancy").isZero();
    long onHand =
        fixtures
            .superuser()
            .sql("SELECT on_hand FROM core.stock_balances WHERE tenant_id = :t")
            .param("t", owner.tenant().id())
            .query(Long.class)
            .single();
    assertThat(onHand).as("never auto-corrected").isEqualTo(53);
    String reason =
        fixtures
            .superuser()
            .sql(
                "SELECT reason FROM core.discrepancies WHERE tenant_id = :t AND discrepancy_type = 'RECONCILIATION'")
            .param("t", owner.tenant().id())
            .query(String.class)
            .single();
    assertThat(reason).startsWith("STOCK:").contains("53").contains("48");
  }
}
