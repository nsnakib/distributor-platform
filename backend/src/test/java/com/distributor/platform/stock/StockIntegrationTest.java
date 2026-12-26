package com.distributor.platform.stock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.Fixtures;
import com.distributor.platform.support.IntegrationTest;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

/** BE-4.01 to BE-4.03: receipts, balances, ledger, adjustments with four-eyes, cycle counts. */
class StockIntegrationTest extends IntegrationTest {

  private record Setup(Staff owner, String warehouse, String product, String unit) {}

  private String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  private Setup setup() throws Exception {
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
    return new Setup(owner, warehouse, product, unit);
  }

  private MvcResult receive(Setup s, int cases, String key) throws Exception {
    return mvc.perform(
            s.owner()
                .as(
                    post("/api/v1/stock/receipts").header("Idempotency-Key", key),
                    "{\"warehouseId\":\""
                        + s.warehouse()
                        + "\",\"supplierRef\":\"PO-1\",\"lines\":[{\"productId\":\""
                        + s.product()
                        + "\",\"unitId\":\""
                        + s.unit()
                        + "\",\"quantity\":"
                        + cases
                        + "}]}"))
        .andReturn();
  }

  @Test
  void receiptsPostMovementsAndBalancesAndAreIdempotent() throws Exception {
    Setup s = setup();
    MvcResult first = receive(s, 5, "key-1");
    assertThat(first.getResponse().getStatus())
        .as(first.getResponse().getContentAsString())
        .isEqualTo(201);
    String receiptId = body(first).get("receiptId").asString();
    assertThat(body(first).get("lines").get(0).get("quantityBase").asLong()).isEqualTo(120);

    MvcResult replay = receive(s, 5, "key-1");
    assertThat(replay.getResponse().getStatus()).isEqualTo(201);
    assertThat(replay.getResponse().getHeader("Idempotent-Replayed")).isEqualTo("true");
    assertThat(body(replay).get("receiptId").asString()).isEqualTo(receiptId);
    assertThat(receive(s, 6, "key-1").getResponse().getStatus()).isEqualTo(422);

    mvc.perform(s.owner().as(get("/api/v1/stock/balances")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].onHandBase").value(120))
        .andExpect(jsonPath("$.items[0].availableBase").value(120))
        .andExpect(jsonPath("$.items[0].sku").value("P-1"));
    mvc.perform(s.owner().as(get("/api/v1/stock/movements").param("type", "RECEIPT")))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].quantityBase").value(120));
    mvc.perform(s.owner().as(get("/api/v1/stock/receipts/" + receiptId)))
        .andExpect(status().isOk());
    mvc.perform(s.owner().as(get("/api/v1/stock/receipts/" + UUID.randomUUID())))
        .andExpect(status().isNotFound());

    mvc.perform(
            s.owner()
                .as(
                    post("/api/v1/stock/receipts"),
                    "{\"warehouseId\":\""
                        + s.warehouse()
                        + "\",\"lines\":[{\"productId\":\""
                        + s.product()
                        + "\",\"unitId\":\""
                        + s.unit()
                        + "\",\"quantity\":1}]}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REQUIRED"));
    mvc.perform(
            s.owner()
                .as(
                    post("/api/v1/stock/receipts").header("Idempotency-Key", "key-2"),
                    "{\"warehouseId\":\""
                        + s.warehouse()
                        + "\",\"lines\":[{\"productId\":\""
                        + s.product()
                        + "\",\"unitId\":\""
                        + UUID.randomUUID()
                        + "\",\"quantity\":1}]}"))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("RECEIPT_INVALID"));

    Staff rep = staff(s.owner().tenant(), "rep", "SALES_REP");
    mvc.perform(rep.as(get("/api/v1/stock/balances"))).andExpect(status().isOk());
    mvc.perform(rep.as(post("/api/v1/stock/receipts").header("Idempotency-Key", "k"), "{}"))
        .andExpect(status().isForbidden());
  }

  @Test
  void adjustmentsNeedAnotherApproverUnlessNobodyElseCan() throws Exception {
    Setup s = setup();
    receive(s, 1, "r-1");
    Fixtures.Tenant tenant = s.owner().tenant();
    Staff manager = staff(tenant, "mgr", "WAREHOUSE_MANAGER");
    String bad =
        "{\"warehouseId\":\""
            + s.warehouse()
            + "\",\"productId\":\""
            + s.product()
            + "\",\"quantityBase\":-5,\"reason\":\"CYCLE_COUNT\",\"note\":\"x\"}";
    mvc.perform(manager.as(post("/api/v1/stock/adjustments").header("Idempotency-Key", "a-0"), bad))
        .andExpect(status().isBadRequest());

    String id =
        body(mvc.perform(
                    manager.as(
                        post("/api/v1/stock/adjustments").header("Idempotency-Key", "a-1"),
                        "{\"warehouseId\":\""
                            + s.warehouse()
                            + "\",\"productId\":\""
                            + s.product()
                            + "\",\"quantityBase\":-5,\"reason\":\"DAMAGED\",\"note\":\"Wet cartons\"}"))
                .andExpect(status().isCreated())
                .andReturn())
            .get("id")
            .asString();
    // The manager has the approve permission, and the owner exists: self-approval is refused.
    mvc.perform(manager.as(post("/api/v1/stock/adjustments/" + id + "/approve")))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("ADJUSTMENT_SELF_APPROVAL"));
    mvc.perform(s.owner().as(post("/api/v1/stock/adjustments/" + id + "/approve")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("APPROVED"))
        .andExpect(jsonPath("$.selfApproved").value(false));
    mvc.perform(s.owner().as(post("/api/v1/stock/adjustments/" + id + "/approve")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ADJUSTMENT_INVALID_TRANSITION"));
    mvc.perform(s.owner().as(get("/api/v1/stock/balances")))
        .andExpect(jsonPath("$.items[0].onHandBase").value(19));
    assertThat(
            fixtures
                .superuser()
                .sql(
                    "SELECT count(*) FROM core.discrepancies WHERE discrepancy_type = 'ADJUSTMENT'")
                .query(Long.class)
                .single())
        .isGreaterThanOrEqualTo(1);

    // Cannot take more than is there.
    String big =
        body(mvc.perform(
                    manager.as(
                        post("/api/v1/stock/adjustments").header("Idempotency-Key", "a-2"),
                        "{\"warehouseId\":\""
                            + s.warehouse()
                            + "\",\"productId\":\""
                            + s.product()
                            + "\",\"quantityBase\":-500,\"reason\":\"LOST\",\"note\":\"Gone\"}"))
                .andReturn())
            .get("id")
            .asString();
    mvc.perform(s.owner().as(post("/api/v1/stock/adjustments/" + big + "/approve")))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("STOCK_INSUFFICIENT"));
    mvc.perform(s.owner().as(post("/api/v1/stock/adjustments/" + big + "/reject"), "{}"))
        .andExpect(status().isBadRequest());
    mvc.perform(
            s.owner()
                .as(
                    post("/api/v1/stock/adjustments/" + big + "/reject"),
                    "{\"reason\":\"Not credible\"}"))
        .andExpect(jsonPath("$.status").value("REJECTED"));
    mvc.perform(s.owner().as(get("/api/v1/stock/adjustments").param("status", "PENDING")))
        .andExpect(jsonPath("$.items.length()").value(0));
  }

  @Test
  void cycleCountVariancesBecomeAdjustmentsAndCloseTheCount() throws Exception {
    Setup s = setup();
    receive(s, 1, "r-1");
    String count =
        body(mvc.perform(
                    s.owner()
                        .as(
                            post("/api/v1/stock/counts").header("Idempotency-Key", "c-1"),
                            "{\"warehouseId\":\"" + s.warehouse() + "\"}"))
                .andExpect(status().isCreated())
                .andReturn())
            .get("id")
            .asString();
    mvc.perform(
            s.owner()
                .as(
                    put("/api/v1/stock/counts/" + count + "/lines"),
                    "{\"lines\":[{\"productId\":\""
                        + s.product()
                        + "\",\"countedBase\":20},{\"productId\":\""
                        + s.product()
                        + "\",\"countedBase\":1}]}"))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("STOCK_COUNT_INVALID"));
    mvc.perform(
            s.owner()
                .as(
                    put("/api/v1/stock/counts/" + count + "/lines"),
                    "{\"lines\":[{\"productId\":\"" + s.product() + "\",\"countedBase\":20}]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.lines[0].systemQty").doesNotExist());
    mvc.perform(s.owner().as(post("/api/v1/stock/counts/" + count + "/submit")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("SUBMITTED"))
        .andExpect(jsonPath("$.lines[0].systemQty").value(24))
        .andExpect(jsonPath("$.lines[0].varianceBase").value(-4));
    MvcResult pending =
        mvc.perform(s.owner().as(get("/api/v1/stock/adjustments").param("status", "PENDING")))
            .andReturn();
    assertThat(body(pending).get("items")).hasSize(1);
    assertThat(body(pending).get("items").get(0).get("reason").asString()).isEqualTo("CYCLE_COUNT");
    String adjustment = body(pending).get("items").get(0).get("id").asString();

    Staff second = staff(s.owner().tenant(), "second", "WAREHOUSE_MANAGER");
    mvc.perform(second.as(post("/api/v1/stock/adjustments/" + adjustment + "/approve")))
        .andExpect(status().isOk());
    mvc.perform(s.owner().as(get("/api/v1/stock/counts/" + count)))
        .andExpect(jsonPath("$.status").value("CLOSED"))
        .andExpect(header().exists("ETag"));
    mvc.perform(s.owner().as(get("/api/v1/stock/balances")))
        .andExpect(jsonPath("$.items[0].onHandBase").value(20));
  }
}
