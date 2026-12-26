package com.distributor.platform.orders;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.distributor.platform.support.IntegrationTest;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/** BE-3.x: order creation, pricing, the submit rules, approval, cancellation and scope. */
class OrderIntegrationTest extends IntegrationTest {

  private record World(
      Staff owner, String warehouse, String product, String unit, String retailer, String route) {}

  private String create(Staff who, String path, String body) throws Exception {
    MvcResult result =
        mvc.perform(who.as(post(path), body)).andExpect(status().isCreated()).andReturn();
    return body(result).get("id").asString();
  }

  /** 10 cases (24 pieces each) in stock, case price 900.00 incl. 15% tax, one retailer. */
  private World world() throws Exception {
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
    String list = create(owner, "/api/v1/price-lists", "{\"code\":\"RETAIL\",\"name\":\"Retail\"}");
    mvc.perform(
            owner.as(
                put("/api/v1/price-lists/" + list + "/items"),
                "{\"items\":[{\"productId\":\""
                    + product
                    + "\",\"unitId\":\""
                    + unit
                    + "\",\"priceMinor\":90000}]}"))
        .andExpect(status().isOk());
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
    return new World(owner, warehouse, product, unit, retailer, route);
  }

  private String orderBody(World w, int cases, int manualBps, boolean submit) {
    return "{\"retailerId\":\""
        + w.retailer()
        + "\",\"lines\":[{\"productId\":\""
        + w.product()
        + "\",\"unitId\":\""
        + w.unit()
        + "\",\"quantity\":"
        + cases
        + (manualBps > 0 ? ",\"manualDiscountBps\":" + manualBps : "")
        + "}],\"submit\":"
        + submit
        + "}";
  }

  private MvcResult placeOrder(Staff who, World w, int cases, int bps, boolean submit)
      throws Exception {
    return mvc.perform(
            who.as(
                post("/api/v1/orders").header("Idempotency-Key", UUID.randomUUID().toString()),
                orderBody(w, cases, bps, submit)))
        .andReturn();
  }

  private String order(Staff who, World w, int cases, int bps, boolean submit) throws Exception {
    MvcResult result = placeOrder(who, w, cases, bps, submit);
    assertThat(result.getResponse().getStatus())
        .as(result.getResponse().getContentAsString())
        .isEqualTo(201);
    return body(result).get("id").asString();
  }

  private MvcResult submit(Staff who, String id, String key) throws Exception {
    return mvc.perform(
            who.as(post("/api/v1/orders/" + id + "/submit").header("Idempotency-Key", key)))
        .andReturn();
  }

  private JsonNode balance(World w) throws Exception {
    return body(mvc.perform(w.owner().as(get("/api/v1/stock/balances"))).andReturn())
        .get("items")
        .get(0);
  }

  @Test
  void draftIsPricedThenSubmitReservesAndCancelReleases() throws Exception {
    World w = world();
    String id = order(w.owner(), w, 2, 0, false);
    mvc.perform(w.owner().as(get("/api/v1/orders/" + id)))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("DRAFT"))
        .andExpect(jsonPath("$.orderNo").isEmpty())
        .andExpect(jsonPath("$.lines.length()").value(1))
        .andExpect(jsonPath("$.lines[0].unitName").value("CASE"))
        .andExpect(jsonPath("$.lines[0].quantityBase").value(48))
        .andExpect(jsonPath("$.lines[0].grossAmount.amountMinor").value(180000))
        .andExpect(jsonPath("$.lines[0].taxAmount.amountMinor").value(23478))
        .andExpect(jsonPath("$.total.amountMinor").value(180000))
        .andExpect(jsonPath("$.taxTotal.amountMinor").value(23478))
        .andExpect(jsonPath("$.allowedActions[0]").value("submit"));
    assertThat(balance(w).get("reservedBase").asLong()).isZero();

    MvcResult first = submit(w.owner(), id, "submit-1");
    assertThat(first.getResponse().getStatus())
        .as(first.getResponse().getContentAsString())
        .isEqualTo(200);
    assertThat(body(first).get("status").asString()).isEqualTo("ACCEPTED");
    assertThat(body(first).get("orderNo").asString()).isEqualTo("SO-000001");
    assertThat(balance(w).get("reservedBase").asLong()).isEqualTo(48);
    assertThat(balance(w).get("availableBase").asLong()).isEqualTo(192);

    MvcResult replay = submit(w.owner(), id, "submit-1");
    assertThat(replay.getResponse().getHeader("Idempotent-Replayed")).isEqualTo("true");
    assertThat(body(replay).get("orderNo").asString()).isEqualTo("SO-000001");
    assertThat(balance(w).get("reservedBase").asLong()).isEqualTo(48);

    // Another submit is not a valid transition and says what is.
    mvc.perform(
            w.owner()
                .as(post("/api/v1/orders/" + id + "/submit").header("Idempotency-Key", "submit-2")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ORDER_INVALID_TRANSITION"))
        .andExpect(jsonPath("$.data.currentStatus").value("ACCEPTED"));
    mvc.perform(
            w.owner()
                .as(patch("/api/v1/orders/" + id).header("If-Match", "\"0\""), "{\"note\":\"x\"}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ORDER_NOT_EDITABLE"));

    mvc.perform(w.owner().as(post("/api/v1/orders/" + id + "/cancel"), "{}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("ORDER_REASON_REQUIRED"));
    mvc.perform(
            w.owner()
                .as(post("/api/v1/orders/" + id + "/cancel"), "{\"reason\":\"Retailer asked\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("CANCELLED"));
    assertThat(balance(w).get("reservedBase").asLong()).isZero();

    mvc.perform(w.owner().as(get("/api/v1/orders/" + id + "/history")))
        .andExpect(jsonPath("$.items.length()").value(3))
        .andExpect(jsonPath("$.items[0].to").value("SUBMITTED"))
        .andExpect(jsonPath("$.items[1].to").value("ACCEPTED"))
        .andExpect(jsonPath("$.items[2].to").value("CANCELLED"))
        .andExpect(jsonPath("$.items[2].reason").value("Retailer asked"));
  }

  @Test
  void createIsIdempotentAndEditsRepriceTheDraft() throws Exception {
    World w = world();
    String key = UUID.randomUUID().toString();
    MvcResult one =
        mvc.perform(
                w.owner()
                    .as(
                        post("/api/v1/orders").header("Idempotency-Key", key),
                        orderBody(w, 1, 0, false)))
            .andReturn();
    MvcResult two =
        mvc.perform(
                w.owner()
                    .as(
                        post("/api/v1/orders").header("Idempotency-Key", key),
                        orderBody(w, 1, 0, false)))
            .andReturn();
    assertThat(two.getResponse().getHeader("Idempotent-Replayed")).isEqualTo("true");
    String id = body(one).get("id").asString();
    assertThat(body(two).get("id").asString()).isEqualTo(id);
    mvc.perform(w.owner().as(get("/api/v1/orders")))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(w.owner().as(post("/api/v1/orders"), orderBody(w, 1, 0, false)))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REQUIRED"));

    mvc.perform(w.owner().as(patch("/api/v1/orders/" + id), "{\"note\":\"x\"}"))
        .andExpect(status().isPreconditionRequired());
    MvcResult edited =
        mvc.perform(
                w.owner()
                    .as(
                        patch("/api/v1/orders/" + id).header("If-Match", "\"0\""),
                        "{\"note\":\"Before noon\",\"lines\":[{\"productId\":\""
                            + w.product()
                            + "\",\"unitId\":\""
                            + w.unit()
                            + "\",\"quantity\":3}]}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.note").value("Before noon"))
            .andExpect(jsonPath("$.total.amountMinor").value(270000))
            .andReturn();
    assertThat(body(edited).get("version").asLong()).isEqualTo(1);
    mvc.perform(
            w.owner()
                .as(patch("/api/v1/orders/" + id).header("If-Match", "\"0\""), "{\"note\":\"y\"}"))
        .andExpect(status().isPreconditionFailed());

    mvc.perform(
            w.owner()
                .as(post("/api/v1/orders").header("Idempotency-Key", "bad-1"), "{\"lines\":[]}"))
        .andExpect(status().isBadRequest());
    mvc.perform(
            w.owner()
                .as(
                    post("/api/v1/orders").header("Idempotency-Key", "bad-2"),
                    orderBody(w, 1, 0, false).replace("\"submit\"", "\"surprise\":1,\"submit\"")))
        .andExpect(status().isBadRequest());
    mvc.perform(
            w.owner()
                .as(
                    post("/api/v1/orders").header("Idempotency-Key", "bad-3"),
                    "{\"retailerId\":\"" + w.retailer() + "\",\"lines\":[]}"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void submitRefusesWhatStockCannotCover() throws Exception {
    World w = world();
    String id = order(w.owner(), w, 11, 0, false);
    MvcResult result = submit(w.owner(), id, "big-1");
    assertThat(result.getResponse().getStatus()).isEqualTo(422);
    JsonNode problem = body(result);
    assertThat(problem.get("code").asString()).isEqualTo("STOCK_INSUFFICIENT");
    assertThat(problem.get("errors").get(0).get("data").get("availableBase").asLong())
        .isEqualTo(240);
    mvc.perform(w.owner().as(get("/api/v1/orders/" + id)))
        .andExpect(jsonPath("$.status").value("DRAFT"))
        .andExpect(jsonPath("$.orderNo").isEmpty());
    assertThat(balance(w).get("reservedBase").asLong()).isZero();
  }

  @Test
  void softRulesHoldTheOrderAndApproverDecides() throws Exception {
    World w = world();
    Staff owner = w.owner();
    // Credit limit below one order.
    MvcResult limit =
        mvc.perform(
                owner.as(
                    put("/api/v1/retailers/" + w.retailer() + "/credit")
                        .header("If-Match", "\"0\"")
                        .contentType("application/json")
                        .content("{\"creditLimitMinor\":100000,\"priceListId\":null}")))
            .andReturn();
    assertThat(limit.getResponse().getStatus()).isEqualTo(200);
    Staff rep = staff(owner.tenant(), "rep", "SALES_REP");
    String repId =
        fixtures
            .superuser()
            .sql("SELECT id FROM core.users WHERE email = :e")
            .param("e", "rep@" + owner.tenant().slug() + ".test")
            .query(String.class)
            .single();
    mvc.perform(
            owner.as(
                put("/api/v1/routes/" + w.route() + "/assignments"),
                "{\"userIds\":[\"" + repId + "\"]}"))
        .andExpect(status().isOk());

    MvcResult held = placeOrder(rep, w, 2, 0, true);
    assertThat(held.getResponse().getStatus())
        .as(held.getResponse().getContentAsString())
        .isEqualTo(201);
    JsonNode order = body(held);
    assertThat(order.get("status").asString()).isEqualTo("ON_HOLD");
    assertThat(order.get("holdReasons").get(0).get("reason").asString()).isEqualTo("CREDIT_LIMIT");
    assertThat(
            order.get("holdReasons").get(0).get("data").get("excess").get("amountMinor").asLong())
        .isEqualTo(80000);
    assertThat(balance(w).get("reservedBase").asLong()).isZero();
    String id = order.get("id").asString();

    mvc.perform(rep.as(get("/api/v1/orders").param("createdById", "me")))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(owner.as(get("/api/v1/orders").param("holdReason", "CREDIT_LIMIT")))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(owner.as(get("/api/v1/orders").param("holdReason", "DISCOUNT_CAP")))
        .andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(owner.as(get("/api/v1/orders").param("status", "ON_HOLD").param("q", "SO-")))
        .andExpect(jsonPath("$.items.length()").value(1));

    // The rep cannot approve their own held order; the owner can.
    mvc.perform(rep.as(post("/api/v1/orders/" + id + "/approve"), "{}"))
        .andExpect(status().isForbidden());
    mvc.perform(
            owner.as(post("/api/v1/orders/" + id + "/approve"), "{\"note\":\"Known good payer\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("ACCEPTED"))
        .andExpect(jsonPath("$.approvedBy").isNotEmpty())
        .andExpect(jsonPath("$.holdReasons.length()").value(0));
    assertThat(balance(w).get("reservedBase").asLong()).isEqualTo(48);
    mvc.perform(owner.as(post("/api/v1/orders/" + id + "/approve"), "{}"))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ORDER_INVALID_TRANSITION"));

    // The same order again within ten minutes is a possible duplicate; rejecting needs a reason.
    String again = order(owner, w, 2, 0, false);
    MvcResult dup = submit(owner, again, "dup-1");
    assertThat(body(dup).get("status").asString()).isEqualTo("ON_HOLD");
    assertThat(body(dup).get("holdReasons").toString()).contains("POSSIBLE_DUPLICATE");
    mvc.perform(owner.as(post("/api/v1/orders/" + again + "/reject"), "{}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("ORDER_REASON_REQUIRED"));
    mvc.perform(
            owner.as(post("/api/v1/orders/" + again + "/reject"), "{\"reason\":\"Double entry\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("REJECTED"))
        .andExpect(jsonPath("$.statusReason").value("Double entry"));
  }

  @Test
  void discountAboveTheCapHoldsAndRepsStayOnTheirRoutes() throws Exception {
    World w = world();
    Staff owner = w.owner();
    String capped = order(owner, w, 1, 600, true);
    mvc.perform(owner.as(get("/api/v1/orders/" + capped)))
        .andExpect(jsonPath("$.status").value("ON_HOLD"))
        .andExpect(jsonPath("$.holdReasons[0].reason").value("DISCOUNT_CAP"))
        .andExpect(jsonPath("$.holdReasons[0].data.capBps").value(500))
        .andExpect(jsonPath("$.lines[0].manualDiscountBps").value(600));

    Staff rep = staff(owner.tenant(), "rep", "SALES_REP");
    // Not assigned to the route yet: the retailer does not exist for this rep.
    assertThat(placeOrder(rep, w, 1, 0, false).getResponse().getStatus()).isEqualTo(404);
    mvc.perform(rep.as(get("/api/v1/orders/" + capped))).andExpect(status().isNotFound());
    mvc.perform(rep.as(get("/api/v1/orders"))).andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(rep.as(post("/api/v1/orders/" + capped + "/cancel"), "{}"))
        .andExpect(status().isNotFound());

    // A blocked retailer cannot be submitted to.
    String draft = order(owner, w, 1, 0, false);
    mvc.perform(owner.as(post("/api/v1/retailers/" + w.retailer() + "/block")))
        .andExpect(status().isOk());
    MvcResult blocked = submit(owner, draft, "blocked-1");
    assertThat(blocked.getResponse().getStatus()).isEqualTo(422);
    assertThat(body(blocked).get("code").asString()).isEqualTo("ORDER_RETAILER_BLOCKED");
  }
}
