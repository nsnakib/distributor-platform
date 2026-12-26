package com.distributor.platform.masterdata;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.IntegrationTest;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/** BE-3.06, BE-4.04: opening balances and opening stock load once, before go-live. */
class OpeningImportIntegrationTest extends IntegrationTest {

  private String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  private MvcResult upload(Staff who, String type, String csv, String key, String warehouseId)
      throws Exception {
    MockMultipartFile file =
        new MockMultipartFile(
            "file", type + ".csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));
    var request = multipart("/api/v1/imports/" + type).file(file).header("Idempotency-Key", key);
    if (warehouseId != null) {
      request.param("warehouseId", warehouseId);
    }
    String host = who.tenant().staffHost();
    return mvc.perform(
            request
                .header("Host", host)
                .header("Origin", "https://" + host)
                .header("Authorization", who.session().bearer())
                .secure(true)
                .with(r -> {
                  r.setServerName(host);
                  r.setRemoteAddr("10.0.0.1");
                  return r;
                }))
        .andReturn();
  }

  private JsonNode finished(Staff who, MvcResult accepted) throws Exception {
    assertThat(accepted.getResponse().getStatus())
        .as(accepted.getResponse().getContentAsString())
        .isEqualTo(202);
    String id = body(accepted).get("id").asString();
    for (int i = 0; i < 100; i++) {
      JsonNode job =
          body(
              mvc.perform(who.as(get("/api/v1/imports/" + id)))
                  .andExpect(status().isOk())
                  .andReturn());
      String state = job.get("status").asString();
      if (!state.equals("QUEUED") && !state.equals("VALIDATING")) {
        return job;
      }
      Thread.sleep(100);
    }
    throw new AssertionError("Import did not finish");
  }

  @Test
  void openingStockAndBalancesLoadOnceAndOnlyBeforeGoLive() throws Exception {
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
    create(
        owner,
        "/api/v1/products/" + product + "/units",
        "{\"unitName\":\"CASE\",\"factorToBase\":24}");
    String route =
        create(
            owner,
            "/api/v1/routes",
            "{\"code\":\"R-1\",\"name\":\"One\",\"warehouseId\":\"" + warehouse + "\"}");
    String retailer =
        create(
            owner,
            "/api/v1/retailers",
            "{\"code\":\"S-1\",\"name\":\"Shop\",\"countryCode\":\"BD\",\"routeId\":\""
                + route
                + "\"}");

    // Opening stock: 3 cases = 72 pieces, needs a warehouse, and only once per product.
    assertThat(
            upload(owner, "opening-stock", "sku,unit_name,quantity\nP-1,CASE,3\n", "os-0", null)
                .getResponse()
                .getStatus())
        .isEqualTo(400);
    JsonNode stock =
        finished(
            owner,
            upload(
                owner, "opening-stock", "sku,unit_name,quantity\nP-1,CASE,3\n", "os-1", warehouse));
    assertThat(stock.get("status").asString()).isEqualTo("COMPLETED");
    mvc.perform(owner.as(get("/api/v1/stock/balances")))
        .andExpect(jsonPath("$.items[0].onHandBase").value(72));
    mvc.perform(owner.as(get("/api/v1/stock/movements").param("type", "OPENING_BALANCE")))
        .andExpect(jsonPath("$.items.length()").value(1));
    JsonNode again =
        finished(
            owner,
            upload(
                owner, "opening-stock", "sku,unit_name,quantity\nP-1,PC,5\n", "os-2", warehouse));
    assertThat(again.get("status").asString()).isEqualTo("FAILED");
    assertThat(again.get("rowsFailed").asInt()).isEqualTo(1);
    mvc.perform(owner.as(get("/api/v1/stock/balances")))
        .andExpect(jsonPath("$.items[0].onHandBase").value(72));

    // Opening balance: signed, once per retailer, visible in balances and the ledger.
    String balances = "retailer_code,amount_minor,effective_date\nS-1,150000,2026-12-31\n";
    JsonNode opening = finished(owner, upload(owner, "opening-balances", balances, "ob-1", null));
    assertThat(opening.get("status").asString()).isEqualTo("COMPLETED");
    mvc.perform(owner.as(get("/api/v1/receivables/balances/" + retailer)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.balance.amountMinor").value(150000))
        .andExpect(jsonPath("$.openOrdersValue.amountMinor").value(0))
        .andExpect(jsonPath("$.creditLimit").isEmpty());
    mvc.perform(owner.as(get("/api/v1/receivables/entries").param("retailerId", retailer)))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].type").value("OPENING_BALANCE"))
        .andExpect(jsonPath("$.items[0].amount.amountMinor").value(150000))
        .andExpect(jsonPath("$.items[0].refType").value("IMPORT_JOB"));
    mvc.perform(owner.as(get("/api/v1/receivables/balances").param("overLimit", "true")))
        .andExpect(jsonPath("$.items.length()").value(0));
    JsonNode twice =
        finished(
            owner,
            upload(
                owner,
                "opening-balances",
                "retailer_code,amount_minor,effective_date\nS-1,-5,2026-12-31\n",
                "ob-2",
                null));
    assertThat(twice.get("status").asString()).isEqualTo("FAILED");
    mvc.perform(owner.as(get("/api/v1/receivables/balances/" + retailer)))
        .andExpect(jsonPath("$.balance.amountMinor").value(150000));

    // The accountant may load balances but not stock.
    Staff accountant = staff(owner.tenant(), "acct", "ACCOUNTANT");
    MvcResult denied =
        upload(
            accountant, "opening-stock", "sku,unit_name,quantity\nP-1,PC,1\n", "os-3", warehouse);
    assertThat(denied.getResponse().getStatus()).isEqualTo(403);
    assertThat(body(denied).get("code").asString()).isEqualTo("IMPORT_TYPE_NOT_ALLOWED");

    // After go-live the opening imports are closed.
    fixtures
        .superuser()
        .sql("UPDATE core.tenant_settings SET go_live_date = current_date - 1 WHERE tenant_id = :t")
        .param("t", owner.tenant().id())
        .update();
    MvcResult late =
        upload(
            owner,
            "opening-balances",
            "retailer_code,amount_minor,effective_date\nS-1,7,2026-12-31\n",
            "ob-3",
            null);
    assertThat(late.getResponse().getStatus()).isEqualTo(422);
    assertThat(body(late).get("code").asString()).isEqualTo("OPENING_IMPORT_AFTER_GO_LIVE");
  }
}
