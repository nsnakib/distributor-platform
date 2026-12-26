package com.distributor.platform.portal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/** BE-8.01 to BE-8.03: the retailer portal's catalogue, cart, checkout, tracking and account. */
class PortalIntegrationTest extends PortalWorld {

  @Test
  void browseCartCheckoutAndTrack() throws Exception {
    World w = world();
    create(
        w.owner(),
        "/api/v1/discount-rules",
        "{\"name\":\"10% off\",\"type\":\"PERCENT\",\"percentBps\":1000,\"productId\":\""
            + w.product()
            + "\",\"validFrom\":\"2026-01-01\"}");

    // Catalogue: priced for this retailer, schemes listed, a stock hint and never a quantity.
    MvcResult catalogue =
        mvc.perform(w.a().as(get("/api/v1/portal/catalogue")))
            .andExpect(status().isOk())
            .andExpect(header().string("Cache-Control", "max-age=60, private"))
            .andExpect(jsonPath("$.items.length()").value(1))
            .andExpect(jsonPath("$.items[0].sku").value("P-1"))
            .andExpect(jsonPath("$.items[0].availability").value("IN_STOCK"))
            .andExpect(jsonPath("$.items[0].schemes.length()").value(1))
            .andExpect(jsonPath("$.items[0].schemes[0].type").value("PERCENT"))
            .andReturn();
    String text = catalogue.getResponse().getContentAsString();
    assertThat(text).doesNotContain("onHand").doesNotContain("reserved");
    JsonNode units = body(catalogue).get("items").get(0).get("units");
    long casePrice = 0;
    for (JsonNode unit : units) {
      if (unit.get("unitName").asString().equals("CASE")) {
        casePrice = unit.get("price").get("amountMinor").asLong();
      }
    }
    assertThat(casePrice).isEqualTo(90000);
    mvc.perform(
            w.a()
                .as(
                    get("/api/v1/portal/catalogue")
                        .header("If-None-Match", catalogue.getResponse().getHeader("ETag"))))
        .andExpect(status().isNotModified());
    mvc.perform(w.a().as(get("/api/v1/portal/catalogue").param("q", "nothing-like-this")))
        .andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(w.a().as(get("/api/v1/portal/catalogue").param("barcode", "8901234567890")))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(w.a().as(get("/api/v1/portal/catalogue").param("categoryId", w.category())))
        .andExpect(jsonPath("$.items.length()").value(1));
    mvc.perform(w.a().as(get("/api/v1/portal/catalogue").param("colour", "red")))
        .andExpect(status().isBadRequest());
    mvc.perform(w.a().as(get("/api/v1/portal/catalogue/categories")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items[0].name").value("Cat"));

    // The hint follows stock.
    setOnHand(w, 5);
    mvc.perform(w.a().as(get("/api/v1/portal/catalogue")))
        .andExpect(jsonPath("$.items[0].availability").value("LOW"));
    setOnHand(w, 0);
    mvc.perform(w.a().as(get("/api/v1/portal/catalogue")))
        .andExpect(jsonPath("$.items[0].availability").value("OUT"));
    setOnHand(w, 240);

    // Cart: starts empty at version 0; replacing needs the version the client saw.
    mvc.perform(w.a().as(get("/api/v1/portal/cart")))
        .andExpect(status().isOk())
        .andExpect(header().string("ETag", "\"0\""))
        .andExpect(jsonPath("$.version").value(0))
        .andExpect(jsonPath("$.lines.length()").value(0));
    mvc.perform(w.a().as(put("/api/v1/portal/cart"), cartBody(w, 2)))
        .andExpect(status().isPreconditionRequired());
    MvcResult filled =
        mvc.perform(
                w.a().as(put("/api/v1/portal/cart").header("If-Match", "\"0\""), cartBody(w, 2)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.version").value(1))
            .andExpect(jsonPath("$.lines[0].quantity").value(2))
            .andExpect(jsonPath("$.lines[0].scheme.name").value("10% off"))
            .andExpect(jsonPath("$.lines[0].availability").value("IN_STOCK"))
            .andReturn();
    // 2 cases at 900.00 less the 10% scheme, tax included (D34).
    assertThat(body(filled).get("totals").get("gross").get("amountMinor").asLong())
        .isEqualTo(180000);
    assertThat(body(filled).get("totals").get("discount").get("amountMinor").asLong())
        .isEqualTo(18000);
    assertThat(body(filled).get("totals").get("total").get("amountMinor").asLong())
        .isEqualTo(162000);
    mvc.perform(w.a().as(put("/api/v1/portal/cart").header("If-Match", "\"0\""), cartBody(w, 3)))
        .andExpect(status().isPreconditionFailed())
        .andExpect(jsonPath("$.code").value("CART_VERSION_CONFLICT"));
    mvc.perform(
            w.a()
                .as(
                    put("/api/v1/portal/cart").header("If-Match", "\"1\""),
                    "{\"items\":[{\"productId\":\""
                        + UUID.randomUUID()
                        + "\",\"unitId\":\""
                        + w.unit()
                        + "\",\"quantity\":1}]}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.errors[0].pointer").value("/items/0/productId"));
    // Another retailer's cart is its own.
    mvc.perform(w.b().as(get("/api/v1/portal/cart")))
        .andExpect(jsonPath("$.version").value(0))
        .andExpect(jsonPath("$.lines.length()").value(0));

    // Checkout.
    String checkoutKey = key();
    String checkoutBody = "{\"cartVersion\":1,\"note\":\"Leave at the gate\"}";
    MvcResult placed =
        mvc.perform(
                w.a()
                    .as(
                        post("/api/v1/portal/orders").header("Idempotency-Key", checkoutKey),
                        checkoutBody))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.status").value("ACCEPTED"))
            .andExpect(jsonPath("$.source").value("PORTAL"))
            .andExpect(jsonPath("$.note").value("Leave at the gate"))
            .andExpect(jsonPath("$.total.amountMinor").value(162000))
            .andReturn();
    JsonNode order = body(placed);
    String orderId = order.get("id").asString();
    assertThat(order.has("holdReasons")).isFalse();
    assertThat(order.get("orderNo").asString()).isNotBlank();
    mvc.perform(
            w.a()
                .as(
                    post("/api/v1/portal/orders").header("Idempotency-Key", checkoutKey),
                    checkoutBody))
        .andExpect(status().isCreated())
        .andExpect(header().string("Idempotent-Replayed", "true"))
        .andExpect(jsonPath("$.id").value(orderId));
    assertThat(
            fixtures
                .superuser()
                .sql("SELECT count(*) FROM core.orders WHERE source = 'PORTAL' AND tenant_id = :t")
                .param("t", w.tenant().id())
                .query(Long.class)
                .single())
        .isEqualTo(1);
    // The cart is converted and a new empty one starts.
    mvc.perform(w.a().as(get("/api/v1/portal/cart")))
        .andExpect(jsonPath("$.version").value(0))
        .andExpect(jsonPath("$.lines.length()").value(0));
    // Stock is reserved by the same order service the staff use.
    assertThat(
            fixtures
                .superuser()
                .sql("SELECT reserved FROM core.stock_balances WHERE tenant_id = :t")
                .param("t", w.tenant().id())
                .query(Long.class)
                .single())
        .isEqualTo(48);

    // Tracking: own orders only, with a timeline and no internal detail.
    mvc.perform(w.a().as(get("/api/v1/portal/orders")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(orderId));
    mvc.perform(w.a().as(get("/api/v1/portal/orders").param("status", "CANCELLED")))
        .andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(w.b().as(get("/api/v1/portal/orders")))
        .andExpect(jsonPath("$.items.length()").value(0));
    MvcResult detail =
        mvc.perform(w.a().as(get("/api/v1/portal/orders/" + orderId)))
            .andExpect(status().isOk())
            .andExpect(header().exists("ETag"))
            .andExpect(jsonPath("$.timeline[0].status").value("SUBMITTED"))
            .andExpect(jsonPath("$.timeline[1].status").value("ACCEPTED"))
            .andExpect(jsonPath("$.lines[0].discountRule.name").value("10% off"))
            .andReturn();
    assertThat(detail.getResponse().getContentAsString())
        .doesNotContain("holdReasons")
        .doesNotContain("manualDiscount")
        .doesNotContain("warehouseId");
    // Staff see it as a portal order in their own list.
    mvc.perform(w.owner().as(get("/api/v1/orders/" + orderId)))
        .andExpect(jsonPath("$.source").value("PORTAL"));

    // Delivered, the order shows its invoice.
    deliver(w, orderId);
    mvc.perform(w.a().as(get("/api/v1/portal/orders/" + orderId)))
        .andExpect(jsonPath("$.status").value("DELIVERED"))
        .andExpect(jsonPath("$.delivery.status").value("DELIVERED"))
        .andExpect(jsonPath("$.delivery.invoiceNo").isNotEmpty());

    // Reorder copies the lines into the cart at current prices.
    mvc.perform(w.a().as(post("/api/v1/portal/orders/" + orderId + "/reorder")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.lines[0].quantity").value(2))
        .andExpect(jsonPath("$.version").value(1));
    mvc.perform(w.a().as(delete("/api/v1/portal/cart")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.lines.length()").value(0));
  }

  @Test
  void reduceToAvailableLowersShortLinesAndKeepsTheCartOtherwise() throws Exception {
    World w = world();
    long version = fillCart(w, w.a(), 11);

    // 11 cases are wanted, 10 exist: refused, nothing is created, the cart is untouched.
    MvcResult refused =
        mvc.perform(
                w.a()
                    .as(
                        post("/api/v1/portal/orders").header("Idempotency-Key", key()),
                        "{\"cartVersion\":" + version + "}"))
            .andExpect(status().isUnprocessableContent())
            .andExpect(jsonPath("$.code").value("STOCK_INSUFFICIENT"))
            .andReturn();
    assertThat(body(refused).get("errors").get(0).get("data").get("availableBase").asLong())
        .isEqualTo(240);
    assertThat(
            fixtures
                .superuser()
                .sql("SELECT count(*) FROM core.orders WHERE tenant_id = :t")
                .param("t", w.tenant().id())
                .query(Long.class)
                .single())
        .isZero();
    mvc.perform(w.a().as(get("/api/v1/portal/cart")))
        .andExpect(jsonPath("$.version").value(version))
        .andExpect(jsonPath("$.lines[0].quantity").value(11));

    MvcResult reduced =
        mvc.perform(
                w.a()
                    .as(
                        post("/api/v1/portal/orders").header("Idempotency-Key", key()),
                        "{\"cartVersion\":" + version + ",\"reduceToAvailable\":true}"))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.status").value("ACCEPTED"))
            .andExpect(jsonPath("$.lines[0].quantity").value(10))
            .andExpect(jsonPath("$.reducedLines[0].requestedBase").value(264))
            .andExpect(jsonPath("$.reducedLines[0].availableBase").value(240))
            .andReturn();
    assertThat(body(reduced).get("total").get("amountMinor").asLong()).isEqualTo(900000);

    // Nothing is left: even with the flag, an order for stock that is gone is refused.
    long next = fillCart(w, w.b(), 1);
    mvc.perform(
            w.b()
                .as(
                    post("/api/v1/portal/orders").header("Idempotency-Key", key()),
                    "{\"cartVersion\":" + next + ",\"reduceToAvailable\":true}"))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("STOCK_INSUFFICIENT"));
  }

  @Test
  void checkoutGuardsAndIdempotencyRules() throws Exception {
    World w = world();
    String empty = "{\"cartVersion\":0}";
    mvc.perform(w.a().as(post("/api/v1/portal/orders").header("Idempotency-Key", key()), empty))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("CART_EMPTY"));
    long version = fillCart(w, w.a(), 1);
    mvc.perform(w.a().as(post("/api/v1/portal/orders"), "{\"cartVersion\":" + version + "}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REQUIRED"));
    mvc.perform(
            w.a()
                .as(
                    post("/api/v1/portal/orders").header("Idempotency-Key", key()),
                    "{\"cartVersion\":" + (version + 5) + "}"))
        .andExpect(status().isPreconditionFailed())
        .andExpect(jsonPath("$.code").value("CART_VERSION_CONFLICT"));
    mvc.perform(
            w.a()
                .as(
                    post("/api/v1/portal/orders").header("Idempotency-Key", key()),
                    "{\"cartVersion\":"
                        + version
                        + ",\"retailerId\":\""
                        + w.b().retailerId()
                        + "\"}"))
        .andExpect(status().isBadRequest());

    String reused = key();
    mvc.perform(
            w.a()
                .as(
                    post("/api/v1/portal/orders").header("Idempotency-Key", reused),
                    "{\"cartVersion\":" + version + "}"))
        .andExpect(status().isCreated());
    mvc.perform(
            w.a()
                .as(
                    post("/api/v1/portal/orders").header("Idempotency-Key", reused),
                    "{\"cartVersion\":" + version + ",\"note\":\"different\"}"))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REUSED"));
  }

  @Test
  void cancelIsOnlyAllowedBeforeTheDistributorStartsWork() throws Exception {
    World w = world();
    JsonNode order = checkout(w.a(), fillCart(w, w.a(), 1));
    assertThat(order.get("status").asString()).isEqualTo("ACCEPTED");
    mvc.perform(w.a().as(post("/api/v1/portal/orders/" + order.get("id").asString() + "/cancel")))
        .andExpect(status().isConflict())
        .andExpect(jsonPath("$.code").value("ORDER_INVALID_TRANSITION"));

    // Over the credit limit the order waits "under review" and the retailer may cancel it.
    fixtures
        .superuser()
        .sql("UPDATE core.retailers SET credit_limit_minor = 1000 WHERE id = :id")
        .param("id", UUID.fromString(w.b().retailerId()))
        .update();
    JsonNode held = checkout(w.b(), fillCart(w, w.b(), 1));
    assertThat(held.get("status").asString()).isEqualTo("ON_HOLD");
    assertThat(held.get("displayStatus").asString()).isEqualTo("UNDER_REVIEW");
    assertThat(held.has("holdReasons")).isFalse();
    assertThat(held.get("allowedActions").get(0).asString()).isEqualTo("cancel");
    mvc.perform(
            w.b()
                .as(
                    post("/api/v1/portal/orders/" + held.get("id").asString() + "/cancel")
                        .header("Idempotency-Key", key()),
                    "{\"reason\":\"Ordered by mistake\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("CANCELLED"));
    assertThat(
            fixtures
                .superuser()
                .sql("SELECT reserved FROM core.stock_balances WHERE tenant_id = :t")
                .param("t", w.tenant().id())
                .query(Long.class)
                .single())
        .isEqualTo(24);
  }

  @Test
  void pricesFollowTheRetailersOwnPriceList() throws Exception {
    World w = world();
    String special =
        create(w.owner(), "/api/v1/price-lists", "{\"code\":\"VIP\",\"name\":\"VIP\"}");
    mvc.perform(
            w.owner()
                .as(
                    put("/api/v1/price-lists/" + special + "/items"),
                    "{\"items\":[{\"productId\":\""
                        + w.product()
                        + "\",\"unitId\":\""
                        + w.unit()
                        + "\",\"priceMinor\":80000}]}"))
        .andExpect(status().isOk());
    fixtures
        .superuser()
        .sql("UPDATE core.retailers SET price_list_id = :l WHERE id = :id")
        .param("l", UUID.fromString(special))
        .param("id", UUID.fromString(w.b().retailerId()))
        .update();
    fillCart(w, w.a(), 1);
    long vip = fillCart(w, w.b(), 1);
    mvc.perform(w.a().as(get("/api/v1/portal/cart")))
        .andExpect(jsonPath("$.totals.total.amountMinor").value(90000));
    mvc.perform(w.b().as(get("/api/v1/portal/cart")))
        .andExpect(jsonPath("$.totals.total.amountMinor").value(80000));
    assertThat(checkout(w.b(), vip).get("total").get("amountMinor").asLong()).isEqualTo(80000);
  }

  @Test
  void balanceFollowsTheTenantSetting() throws Exception {
    World w = world();
    mvc.perform(w.a().as(get("/api/v1/portal/account")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.balance.amountMinor").value(0))
        .andExpect(jsonPath("$.recentEntries.length()").value(0));
    mvc.perform(w.a().as(get("/api/v1/portal/invoices")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(0));
    mvc.perform(w.a().as(get("/api/v1/portal/account/statement")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.entries.length()").value(0))
        .andExpect(jsonPath("$.closing.amountMinor").value(0));

    // One delivered order puts an invoice on the account.
    JsonNode order = checkout(w.a(), fillCart(w, w.a(), 2));
    deliver(w, order.get("id").asString());
    mvc.perform(w.a().as(get("/api/v1/portal/account")))
        .andExpect(jsonPath("$.balance.amountMinor").value(180000))
        .andExpect(jsonPath("$.recentEntries[0].type").value("INVOICE"));
    mvc.perform(w.a().as(get("/api/v1/portal/invoices")))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].amount.amountMinor").value(180000))
        .andExpect(jsonPath("$.items[0].orderNo").value(order.get("orderNo").asString()));
    mvc.perform(w.a().as(get("/api/v1/portal/account/statement")))
        .andExpect(jsonPath("$.entries.length()").value(1))
        .andExpect(jsonPath("$.closing.amountMinor").value(180000));
    mvc.perform(w.b().as(get("/api/v1/portal/account")))
        .andExpect(jsonPath("$.balance.amountMinor").value(0));

    // The distributor hides balances from retailers (D38).
    String etag =
        mvc.perform(w.owner().as(get("/api/v1/tenant-settings")))
            .andReturn()
            .getResponse()
            .getHeader("ETag");
    mvc.perform(
            w.owner()
                .as(patch("/api/v1/tenant-settings").header("If-Match", etag))
                .contentType("application/merge-patch+json")
                .content("{\"portalShowBalance\":false}"))
        .andExpect(status().isOk());
    for (String path :
        new String[] {
          "/api/v1/portal/account", "/api/v1/portal/invoices", "/api/v1/portal/account/statement"
        }) {
      mvc.perform(w.a().as(get(path)))
          .andExpect(status().isNotFound())
          .andExpect(jsonPath("$.code").value("NOT_FOUND"));
    }
    // Orders and payments stay available.
    mvc.perform(w.a().as(get("/api/v1/portal/orders"))).andExpect(status().isOk());
    mvc.perform(w.a().as(get("/api/v1/portal/payments"))).andExpect(status().isOk());
  }

  @Test
  void paymentReferenceWaitsForTheAccountant() throws Exception {
    World w = world();
    String paymentKey = key();
    String payment =
        "{\"amount\":{\"amountMinor\":300000,\"currency\":\"BDT\"},\"method\":\"MOBILE_WALLET\","
            + "\"reference\":\"TXN 9KD72HQ4\",\"paidOn\":\""
            + java.time.LocalDate.now(clock)
            + "\"}";
    MvcResult submitted =
        mvc.perform(
                w.a()
                    .as(
                        post("/api/v1/portal/payments").header("Idempotency-Key", paymentKey),
                        payment))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.status").value("PENDING_VERIFICATION"))
            .andExpect(jsonPath("$.source").value("PORTAL"))
            .andExpect(jsonPath("$.reference").value("TXN 9KD72HQ4"))
            .andReturn();
    String id = body(submitted).get("id").asString();
    mvc.perform(
            w.a()
                .as(post("/api/v1/portal/payments").header("Idempotency-Key", paymentKey), payment))
        .andExpect(status().isCreated())
        .andExpect(header().string("Idempotent-Replayed", "true"))
        .andExpect(jsonPath("$.id").value(id));
    assertThat(
            fixtures
                .superuser()
                .sql("SELECT count(*) FROM core.payments WHERE tenant_id = :t")
                .param("t", w.tenant().id())
                .query(Long.class)
                .single())
        .isEqualTo(1);
    // No ledger entry until verified.
    mvc.perform(w.a().as(get("/api/v1/portal/account")))
        .andExpect(jsonPath("$.balance.amountMinor").value(0));
    mvc.perform(w.a().as(get("/api/v1/portal/payments")))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].status").value("PENDING_VERIFICATION"));
    mvc.perform(w.b().as(get("/api/v1/portal/payments")))
        .andExpect(jsonPath("$.items.length()").value(0));

    // Rules: a reference is required, the amount is positive, the same reference is not reused.
    mvc.perform(
            w.a()
                .as(
                    post("/api/v1/portal/payments").header("Idempotency-Key", key()),
                    payment.replace("\"reference\":\"TXN 9KD72HQ4\",", "")))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.errors[0].pointer").value("/reference"));
    mvc.perform(
            w.a()
                .as(
                    post("/api/v1/portal/payments").header("Idempotency-Key", key()),
                    payment.replace("300000", "0").replace("TXN 9KD72HQ4", "TXN 2")))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("PAYMENT_AMOUNT_INVALID"));
    mvc.perform(w.a().as(post("/api/v1/portal/payments"), payment))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("IDEMPOTENCY_KEY_REQUIRED"));
    mvc.perform(w.b().as(post("/api/v1/portal/payments").header("Idempotency-Key", key()), payment))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.errors[0].code").value("DUPLICATE"));

    // The Accountant verifies it; the balance falls by the amount.
    mvc.perform(
            w.accountant()
                .staff()
                .as(post("/api/v1/payments/" + id + "/verify").header("If-Match", "\"0\""), "{}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("VERIFIED"));
    mvc.perform(w.a().as(get("/api/v1/portal/account")))
        .andExpect(jsonPath("$.balance.amountMinor").value(-300000))
        .andExpect(jsonPath("$.recentEntries[0].type").value("PAYMENT"));
    mvc.perform(w.a().as(get("/api/v1/portal/payments")))
        .andExpect(jsonPath("$.items[0].status").value("VERIFIED"));
  }

  @Test
  void returnRequestFollowsTheDeliveryWindow() throws Exception {
    World w = world();
    JsonNode order = checkout(w.a(), fillCart(w, w.a(), 2));
    String orderId = order.get("id").asString();
    String line =
        body(mvc.perform(w.owner().as(get("/api/v1/orders/" + orderId))).andReturn())
            .get("lines")
            .get(0)
            .get("id")
            .asString();
    String request =
        "{\"orderId\":\""
            + orderId
            + "\",\"reason\":\"Cartons crushed\",\"lines\":[{\"orderLineId\":\""
            + line
            + "\",\"quantityBase\":6,\"condition\":\"DAMAGED\"}]}";

    // Not delivered yet.
    mvc.perform(w.a().as(post("/api/v1/portal/returns").header("Idempotency-Key", key()), request))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("RETURN_ORDER_NOT_DELIVERED"));

    deliver(w, orderId);
    String returnKey = key();
    MvcResult requested =
        mvc.perform(
                w.a()
                    .as(
                        post("/api/v1/portal/returns").header("Idempotency-Key", returnKey),
                        request))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.status").value("REQUESTED"))
            .andExpect(jsonPath("$.source").value("PORTAL"))
            .andExpect(jsonPath("$.lines[0].quantityBase").value(6))
            .andReturn();
    String returnId = body(requested).get("id").asString();
    assertThat(requested.getResponse().getContentAsString())
        .doesNotContain("requestedBy")
        .doesNotContain("warehouseId");
    mvc.perform(
            w.a().as(post("/api/v1/portal/returns").header("Idempotency-Key", returnKey), request))
        .andExpect(header().string("Idempotent-Replayed", "true"))
        .andExpect(jsonPath("$.id").value(returnId));
    mvc.perform(w.a().as(get("/api/v1/portal/returns")))
        .andExpect(jsonPath("$.items.length()").value(1))
        .andExpect(jsonPath("$.items[0].id").value(returnId));
    // Staff see and decide it like any other return.
    mvc.perform(w.manager().staff().as(get("/api/v1/returns/" + returnId)))
        .andExpect(jsonPath("$.source").value("PORTAL"));

    // More than was delivered is refused; another retailer's order is not found.
    mvc.perform(
            w.a()
                .as(
                    post("/api/v1/portal/returns").header("Idempotency-Key", key()),
                    request.replace("\"quantityBase\":6", "\"quantityBase\":48")))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("RETURN_QUANTITY_EXCEEDS_DELIVERED"));
    mvc.perform(w.b().as(post("/api/v1/portal/returns").header("Idempotency-Key", key()), request))
        .andExpect(status().isNotFound());
    mvc.perform(w.b().as(get("/api/v1/portal/returns")))
        .andExpect(jsonPath("$.items.length()").value(0));

    // After the return window (default 7 days) the request is refused.
    fixtures
        .superuser()
        .sql("UPDATE core.deliveries SET occurred_at = :at WHERE tenant_id = :t")
        .param("at", java.sql.Timestamp.from(clock.instant().minus(Duration.ofDays(9))))
        .param("t", w.tenant().id())
        .update();
    mvc.perform(
            w.a()
                .as(
                    post("/api/v1/portal/returns").header("Idempotency-Key", key()),
                    request.replace("\"quantityBase\":6", "\"quantityBase\":1")))
        .andExpect(status().isUnprocessableContent())
        .andExpect(jsonPath("$.code").value("RETURN_WINDOW_EXPIRED"));
  }

  private void setOnHand(World w, long onHand) {
    fixtures
        .superuser()
        .sql(
            "UPDATE core.stock_balances SET on_hand = :n, reserved = LEAST(reserved, :n) WHERE tenant_id = :t")
        .param("n", onHand)
        .param("t", w.tenant().id())
        .update();
  }
}
