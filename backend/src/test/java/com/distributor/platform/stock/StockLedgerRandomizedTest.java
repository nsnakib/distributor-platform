package com.distributor.platform.stock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.jobs.TenantJobRunner;
import com.distributor.platform.stock.application.StockService;
import com.distributor.platform.support.IntegrationTest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MvcResult;

/**
 * BE-4.06: whatever mix of receipts, reservations and releases happens, the cached balances equal
 * the ledger, reserved never exceeds on hand, and a model kept beside the database agrees.
 */
class StockLedgerRandomizedTest extends IntegrationTest {

  @Autowired private StockService stock;
  @Autowired private JdbcClient jdbc;
  @Autowired private TenantJobRunner runner;

  private String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  @Test
  void randomSequencesKeepBalancesEqualToTheLedger() throws Exception {
    Staff owner = staff(fixtures.tenant(), "owner", "OWNER");
    create(
        owner,
        "/api/v1/tax-rates",
        "{\"categoryCode\":\"STD\",\"name\":\"Standard\",\"rateBps\":1500}");
    UUID warehouse =
        UUID.fromString(
            create(
                owner,
                "/api/v1/warehouses",
                "{\"code\":\"MAIN\",\"name\":\"Main\",\"countryCode\":\"BD\",\"timeZone\":\"Asia/Dhaka\"}"));
    String category = create(owner, "/api/v1/categories", "{\"code\":\"C\",\"name\":\"Cat\"}");
    List<UUID> products = new ArrayList<>();
    for (int i = 0; i < 3; i++) {
      products.add(
          UUID.fromString(
              create(
                  owner,
                  "/api/v1/products",
                  "{\"sku\":\"P-"
                      + i
                      + "\",\"name\":\"Prod\",\"categoryId\":\""
                      + category
                      + "\",\"baseUnit\":\"PC\",\"taxCategory\":\"STD\"}")));
    }

    for (long round = 1; round <= 5; round++) {
      long seed = round;
      Random random = new Random(seed);
      Map<UUID, long[]> model = new HashMap<>();
      products.forEach(p -> model.put(p, new long[] {0, 0}));
      // The balances carry over between seeds, so start the model from the database.
      runner.runForTenant(
          "ledger-model",
          owner.tenant().id(),
          tenant ->
              stock
                  .balances(warehouse, products, false)
                  .forEach((p, b) -> model.put(p, b.clone())));
      int refused = 0;
      AuditWriter.Actor actor = AuditWriter.Actor.system("ledger-random");
      // One transaction per step: a refused reservation rolls its own transaction back.
      for (int step = 0; step < 120; step++) {
        UUID product = products.get(random.nextInt(products.size()));
        long[] m = model.get(product);
        StockService.Ref ref = new StockService.Ref("ORDER", UUID.randomUUID());
        int kind = random.nextInt(3);
        long qty = 1L + random.nextInt(kind == 0 ? 50 : 40);
        if (kind == 2) {
          if (m[1] == 0) {
            continue;
          }
          qty = 1L + random.nextInt((int) m[1]);
        }
        long amount = qty;
        try {
          runner.runForTenant(
              "ledger-step",
              owner.tenant().id(),
              tenant -> {
                switch (kind) {
                  case 0 -> stock.receive(warehouse, product, amount, ref, null, actor, null);
                  case 1 ->
                      stock.reserve(
                          warehouse, List.of(new StockService.Need(product, amount)), ref, actor);
                  default ->
                      stock.release(
                          warehouse, List.of(new StockService.Need(product, amount)), ref, actor);
                }
              });
          switch (kind) {
            case 0 -> m[0] += amount;
            case 1 -> m[1] += amount;
            default -> m[1] -= amount;
          }
        } catch (ApiException e) {
          assertThat(kind).isEqualTo(1);
          assertThat(e.code()).isEqualTo(ErrorCode.STOCK_INSUFFICIENT);
          assertThat(m[0] - m[1]).isLessThan(amount);
          refused++;
        }
      }
      runner.runForTenant(
          "ledger-check",
          owner.tenant().id(),
          tenant -> {
            Map<UUID, long[]> actual = stock.balances(warehouse, products, false);
            for (UUID product : products) {
              assertThat(actual.get(product)).as("seed " + seed).isEqualTo(model.get(product));
              assertThat(actual.get(product)[1]).isLessThanOrEqualTo(actual.get(product)[0]);
            }
          });
      assertThat(refused).as("some reservations were refused").isGreaterThanOrEqualTo(0);
      AtomicInteger drift = new AtomicInteger(-1);
      runner.runForTenant(
          "ledger-reconcile",
          owner.tenant().id(),
          tenant ->
              drift.set(
                  jdbc.sql("SELECT count(*) FROM core.stock_reconciliation()")
                      .query(Integer.class)
                      .single()));
      assertThat(drift.get()).as("seed " + seed + " ledger drift").isZero();
    }
  }
}
