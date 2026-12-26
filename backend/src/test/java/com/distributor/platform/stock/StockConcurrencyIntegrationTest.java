package com.distributor.platform.stock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.common.jobs.TenantJobRunner;
import com.distributor.platform.reconciliation.application.ReconciliationJob;
import com.distributor.platform.support.IntegrationTest;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MvcResult;

/** BE-4.06: fifty orders race for the last ten units; exactly ten win and the books balance. */
class StockConcurrencyIntegrationTest extends IntegrationTest {

  @Autowired private ReconciliationJob reconciliation;
  @Autowired private TenantJobRunner runner;

  private String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  private String createOrder(Staff who, String body) throws Exception {
    MvcResult result =
        mvc.perform(
                who.as(
                    post("/api/v1/orders").header("Idempotency-Key", UUID.randomUUID().toString()),
                    body))
            .andExpect(status().isCreated())
            .andReturn();
    return body(result).get("id").asString();
  }

  @Test
  void fiftyOrdersCompetingForTenUnitsNeverOversell() throws Exception {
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
        body(mvc.perform(owner.as(get("/api/v1/products/" + product))).andReturn())
            .get("units")
            .get(0)
            .get("id")
            .asString();
    String list = create(owner, "/api/v1/price-lists", "{\"code\":\"RETAIL\",\"name\":\"Retail\"}");
    mvc.perform(
            owner.as(
                put("/api/v1/price-lists/" + list + "/items"),
                "{\"items\":[{\"productId\":\""
                    + product
                    + "\",\"unitId\":\""
                    + unit
                    + "\",\"priceMinor\":1000}]}"))
        .andExpect(status().isOk());
    String route =
        create(
            owner,
            "/api/v1/routes",
            "{\"code\":\"R-1\",\"name\":\"One\",\"warehouseId\":\"" + warehouse + "\"}");
    mvc.perform(
            owner.as(
                post("/api/v1/stock/receipts").header("Idempotency-Key", "stock-in"),
                "{\"warehouseId\":\""
                    + warehouse
                    + "\",\"lines\":[{\"productId\":\""
                    + product
                    + "\",\"unitId\":\""
                    + unit
                    + "\",\"quantity\":10}]}"))
        .andExpect(status().isCreated());

    // One retailer per order so the duplicate rule does not interfere.
    int orders = 50;
    List<String> drafts = new ArrayList<>();
    for (int i = 0; i < orders; i++) {
      String retailer =
          create(
              owner,
              "/api/v1/retailers",
              "{\"code\":\"S-"
                  + i
                  + "\",\"name\":\"Shop "
                  + i
                  + "\",\"countryCode\":\"BD\",\"routeId\":\""
                  + route
                  + "\"}");
      drafts.add(
          createOrder(
              owner,
              "{\"retailerId\":\""
                  + retailer
                  + "\",\"lines\":[{\"productId\":\""
                  + product
                  + "\",\"unitId\":\""
                  + unit
                  + "\",\"quantity\":1}]}"));
    }
    assertThat(drafts).hasSize(orders);

    ExecutorService pool = Executors.newFixedThreadPool(16);
    CountDownLatch start = new CountDownLatch(1);
    List<Future<Integer>> results = new ArrayList<>();
    for (String id : drafts) {
      Callable<Integer> submit =
          () -> {
            start.await();
            return mvc.perform(
                    owner.as(
                        post("/api/v1/orders/" + id + "/submit")
                            .header("Idempotency-Key", UUID.randomUUID().toString())))
                .andReturn()
                .getResponse()
                .getStatus();
          };
      results.add(pool.submit(submit));
    }
    start.countDown();
    int accepted = 0;
    int refused = 0;
    for (Future<Integer> result : results) {
      int code = result.get();
      if (code == 200) {
        accepted++;
      } else if (code == 422) {
        refused++;
      } else {
        throw new AssertionError("Unexpected status " + code);
      }
    }
    pool.shutdown();

    assertThat(accepted).isEqualTo(10);
    assertThat(refused).isEqualTo(40);
    long[] balance =
        fixtures
            .superuser()
            .sql("SELECT on_hand, reserved FROM core.stock_balances WHERE tenant_id = :t")
            .param("t", owner.tenant().id())
            .query((rs, n) -> new long[] {rs.getLong(1), rs.getLong(2)})
            .single();
    assertThat(balance).containsExactly(10, 10);
    long accepted2 =
        fixtures
            .superuser()
            .sql("SELECT count(*) FROM core.orders WHERE tenant_id = :t AND status = 'ACCEPTED'")
            .param("t", owner.tenant().id())
            .query(Long.class)
            .single();
    assertThat(accepted2).isEqualTo(10);

    AtomicInteger problems = new AtomicInteger();
    runner.runForTenant(
        "concurrency-test",
        owner.tenant().id(),
        tenant -> problems.set(reconciliation.reconcileTenant()));
    assertThat(problems.get()).as("ledger, balances and reservations agree").isZero();
  }
}
