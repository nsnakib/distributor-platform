package com.distributor.platform.fulfilment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/** BE-6.01 to BE-6.05: deliveries, offline sync, trip check-in, returns, field collections. */
class DeliveryIntegrationTest extends FulfilmentWorld {

  private static String key() {
    return UUID.randomUUID().toString();
  }

  /** Packs the order, plans it (with the others) on one trip and dispatches it. */
  private String dispatched(World w, String... orders) throws Exception {
    for (String order : orders) {
      packInFull(w, order);
    }
    MvcResult planned = plan(w, w.route(), orders);
    assertThat(planned.getResponse().getStatus())
        .as(planned.getResponse().getContentAsString())
        .isEqualTo(201);
    String tripId = body(planned).get("id").asString();
    MvcResult result =
        mvc.perform(w.manager().staff().as(post("/api/v1/delivery-trips/" + tripId + "/dispatch")))
            .andReturn();
    assertThat(result.getResponse().getStatus())
        .as(result.getResponse().getContentAsString())
        .isEqualTo(200);
    return tripId;
  }

  private JsonNode deliveryOf(World w, String tripId, String orderId) throws Exception {
    JsonNode trip =
        body(
            mvc.perform(w.driver().staff().as(get("/api/v1/delivery-trips/" + tripId)))
                .andReturn());
    for (JsonNode d : trip.get("deliveries")) {
      if (d.get("orderId").asString().equals(orderId)) {
        return body(
            mvc.perform(w.driver().staff().as(get("/api/v1/deliveries/" + d.get("id").asString())))
                .andReturn());
      }
    }
    throw new AssertionError("no delivery for order " + orderId);
  }

  private long balanceOf(String retailer) {
    return fixtures
        .superuser()
        .sql("SELECT balance_minor FROM core.retailer_balances WHERE retailer_id = :r")
        .param("r", UUID.fromString(retailer))
        .query(Long.class)
        .single();
  }

  private long onHand(World w) throws Exception {
    return balance(w).get("onHandBase").asLong();
  }

  private MvcResult confirm(World w, String delivery, String key, String json) throws Exception {
    return mvc.perform(
            w.driver()
                .staff()
                .as(
                    post("/api/v1/deliveries/" + delivery + "/confirm")
                        .header("Idempotency-Key", key),
                    json))
        .andReturn();
  }

  private static final String AT = Instant.now().minusSeconds(60).toString();

  private static String confirmBody(String line, long delivered, long shortBase, long refused) {
    return "{\"occurredAt\":\""
        + AT
        + "\",\"lines\":[{\"orderLineId\":\""
        + line
        + "\",\"deliveredBase\":"
        + delivered
        + ",\"shortBase\":"
        + shortBase
        + ",\"refusedBase\":"
        + refused
        + ",\"reason\":\"DAMAGED_PACKAGING\"}]}";
  }

  @Test
  void partialDeliveryInvoicesWhatWasDeliveredAndCheckInCountsTheRest() throws Exception {
    World w = world();
    String order = accepted(w, w.retailer(), 2);
    String tripId = dispatched(w, order);
    JsonNode delivery = deliveryOf(w, tripId, order);
    String id = delivery.get("id").asString();
    String line = delivery.get("lines").get(0).get("orderLineId").asString();
    assertThat(delivery.get("lines").get(0).get("dispatchedBase").asLong()).isEqualTo(48);
    assertThat(onHand(w)).isEqualTo(192);

    mvc.perform(w.driver().staff().as(get("/api/v1/deliveries?driverId=me")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(1));

    MvcResult mismatch = confirm(w, id, key(), confirmBody(line, 40, 0, 0));
    assertThat(mismatch.getResponse().getStatus()).isEqualTo(422);
    assertThat(body(mismatch).get("code").asString()).isEqualTo("DELIVERY_QUANTITY_MISMATCH");

    String confirmKey = key();
    MvcResult confirmed = confirm(w, id, confirmKey, confirmBody(line, 36, 0, 12));
    assertThat(confirmed.getResponse().getStatus())
        .as(confirmed.getResponse().getContentAsString())
        .isEqualTo(200);
    JsonNode done = body(confirmed);
    assertThat(done.get("status").asString()).isEqualTo("PARTIALLY_DELIVERED");
    assertThat(done.get("orderStatus").asString()).isEqualTo("PARTIALLY_DELIVERED");
    // 2 cases at 1,800.00 (tax included): 36 of 48 pieces delivered.
    assertThat(done.get("invoice").get("amount").get("amountMinor").asLong()).isEqualTo(135000);
    assertThat(done.get("invoice").get("invoiceNo").asString()).isEqualTo("INV-000001");
    assertThat(done.get("lines").get(0).get("undeliveredReason").asString()).isEqualTo("DAMAGED");
    assertThat(balanceOf(w.retailer())).isEqualTo(135000);

    mvc.perform(
            w.driver()
                .staff()
                .as(
                    post("/api/v1/deliveries/" + id + "/confirm")
                        .header("Idempotency-Key", confirmKey),
                    confirmBody(line, 36, 0, 12)))
        .andExpect(status().isOk())
        .andExpect(header().string("Idempotent-Replayed", "true"));
    MvcResult again = confirm(w, id, key(), confirmBody(line, 36, 0, 12));
    assertThat(again.getResponse().getStatus()).isEqualTo(409);
    assertThat(body(again).get("code").asString()).isEqualTo("DELIVERY_INVALID_TRANSITION");
    assertThat(balanceOf(w.retailer())).isEqualTo(135000);

    // Only the driver of the trip may act on it.
    MvcResult stranger =
        mvc.perform(
                w.picker()
                    .staff()
                    .as(
                        post("/api/v1/deliveries/" + id + "/confirm")
                            .header("Idempotency-Key", key()),
                        confirmBody(line, 36, 0, 12)))
            .andReturn();
    assertThat(stranger.getResponse().getStatus()).isIn(403, 404, 409);

    mvc.perform(w.driver().staff().as(post("/api/v1/delivery-trips/" + tripId + "/mark-returned")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("RETURNED"));
    mvc.perform(w.manager().staff().as(get("/api/v1/delivery-trips/" + tripId + "/check-in-sheet")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.expected[0].expectedBackBase").value(12))
        .andExpect(jsonPath("$.expected[0].byReason.DAMAGED").value(12));

    MvcResult incomplete =
        mvc.perform(
                w.manager()
                    .staff()
                    .as(
                        post("/api/v1/delivery-trips/" + tripId + "/check-in")
                            .header("Idempotency-Key", key()),
                        "{}"))
            .andReturn();
    assertThat(incomplete.getResponse().getStatus()).isEqualTo(422);
    assertThat(body(incomplete).get("code").asString()).isEqualTo("TRIP_CHECK_IN_INCOMPLETE");

    MvcResult checked =
        mvc.perform(
                w.manager()
                    .staff()
                    .as(
                        post("/api/v1/delivery-trips/" + tripId + "/check-in")
                            .header("Idempotency-Key", key()),
                        "{\"lines\":[{\"productId\":\"" + w.product() + "\",\"countedBase\":10}]}"))
            .andReturn();
    assertThat(checked.getResponse().getStatus())
        .as(checked.getResponse().getContentAsString())
        .isEqualTo(200);
    assertThat(body(checked).get("status").asString()).isEqualTo("CLOSED");
    assertThat(body(checked).get("variances").get(0).get("varianceBase").asLong()).isEqualTo(-2);
    assertThat(onHand(w)).isEqualTo(202);
    long variances =
        fixtures
            .superuser()
            .sql(
                "SELECT count(*) FROM core.discrepancies WHERE tenant_id = :t AND discrepancy_type = 'CHECK_IN_VARIANCE'"
                    + " AND qty_base = 2")
            .param("t", w.owner().tenant().id())
            .query(Long.class)
            .single();
    assertThat(variances).isEqualTo(1);
    mvc.perform(
            w.manager()
                .staff()
                .as(
                    post("/api/v1/delivery-trips/" + tripId + "/check-in")
                        .header("Idempotency-Key", key()),
                    "{}"))
        .andExpect(status().isConflict());
    assertThat(reconcile(w)).isZero();
  }

  @Test
  void failedDeliveryIsRescheduledAfterCheckInAndThenReturned() throws Exception {
    World w = world();
    String order = accepted(w, w.retailer(), 1);
    String tripId = dispatched(w, order);
    String id = deliveryOf(w, tripId, order).get("id").asString();

    mvc.perform(
            w.driver()
                .staff()
                .as(
                    post("/api/v1/deliveries/" + id + "/fail").header("Idempotency-Key", key()),
                    "{\"reason\":\"SHOP_CLOSED\",\"occurredAt\":\"" + Instant.now() + "\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("FAILED"))
        .andExpect(jsonPath("$.orderStatus").value("DELIVERY_FAILED"));
    assertThat(balanceOf(w.retailer())).isZero();
    MvcResult early =
        mvc.perform(w.manager().staff().as(post("/api/v1/orders/" + order + "/reschedule")))
            .andReturn();
    assertThat(early.getResponse().getStatus()).isEqualTo(409);
    assertThat(body(early).get("code").asString()).isEqualTo("ORDER_DELIVERY_RETURN_PENDING");

    MvcResult unresolved =
        mvc.perform(
                w.driver().staff().as(post("/api/v1/delivery-trips/" + tripId + "/mark-returned")))
            .andReturn();
    assertThat(unresolved.getResponse().getStatus()).isEqualTo(200);
    mvc.perform(
            w.manager()
                .staff()
                .as(
                    post("/api/v1/delivery-trips/" + tripId + "/check-in")
                        .header("Idempotency-Key", key()),
                    "{\"lines\":[{\"productId\":\"" + w.product() + "\",\"countedBase\":24}]}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.variances.length()").value(0));
    assertThat(onHand(w)).isEqualTo(240);

    mvc.perform(w.manager().staff().as(post("/api/v1/orders/" + order + "/reschedule")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("PACKED"));
    assertThat(balance(w).get("reservedBase").asLong()).isEqualTo(24);

    // The second attempt: plan, dispatch, deliver in full.
    MvcResult second = plan(w, w.route(), order);
    String secondTrip = body(second).get("id").asString();
    assertThat(body(second).get("deliveries").get(0).get("attemptNo").asInt()).isEqualTo(2);
    mvc.perform(w.manager().staff().as(post("/api/v1/delivery-trips/" + secondTrip + "/dispatch")))
        .andExpect(status().isOk());
    JsonNode delivery = deliveryOf(w, secondTrip, order);
    String line = delivery.get("lines").get(0).get("orderLineId").asString();
    MvcResult full = confirm(w, delivery.get("id").asString(), key(), confirmBody(line, 24, 0, 0));
    assertThat(full.getResponse().getStatus()).isEqualTo(200);
    assertThat(body(full).get("status").asString()).isEqualTo("DELIVERED");
    assertThat(balanceOf(w.retailer())).isEqualTo(90000);

    // Return: more than was delivered is refused; the approver cannot be the requester.
    String returnBody =
        "{\"orderId\":\""
            + order
            + "\",\"reason\":\"Customer changed mind\",\"lines\":[{\"orderLineId\":\""
            + line
            + "\",\"quantityBase\":4,\"condition\":\"GOOD\"},{\"orderLineId\":\""
            + line
            + "\",\"quantityBase\":2,\"condition\":\"DAMAGED\"}]}";
    MvcResult tooMany =
        mvc.perform(
                w.manager()
                    .staff()
                    .as(
                        post("/api/v1/returns").header("Idempotency-Key", key()),
                        returnBody.replace("\"quantityBase\":4", "\"quantityBase\":23")))
            .andReturn();
    assertThat(tooMany.getResponse().getStatus()).isEqualTo(422);
    assertThat(body(tooMany).get("code").asString()).isEqualTo("RETURN_QUANTITY_EXCEEDS_DELIVERED");
    MvcResult requested =
        mvc.perform(
                w.manager()
                    .staff()
                    .as(post("/api/v1/returns").header("Idempotency-Key", key()), returnBody))
            .andReturn();
    assertThat(requested.getResponse().getStatus())
        .as(requested.getResponse().getContentAsString())
        .isEqualTo(201);
    String ret = body(requested).get("id").asString();
    assertThat(body(requested).get("status").asString()).isEqualTo("REQUESTED");
    assertThat(body(requested).get("source").asString()).isEqualTo("COUNTER");

    MvcResult early2 =
        mvc.perform(
                w.manager()
                    .staff()
                    .as(
                        post("/api/v1/returns/" + ret + "/receive"),
                        "{\"warehouseId\":\"" + w.warehouse() + "\"}"))
            .andReturn();
    assertThat(early2.getResponse().getStatus()).isEqualTo(409);
    assertThat(body(early2).get("code").asString()).isEqualTo("RETURN_INVALID_TRANSITION");
    MvcResult self =
        mvc.perform(w.manager().staff().as(post("/api/v1/returns/" + ret + "/approve"), "{}"))
            .andReturn();
    assertThat(self.getResponse().getStatus()).isEqualTo(422);
    assertThat(body(self).get("code").asString()).isEqualTo("RETURN_SELF_APPROVAL");
    mvc.perform(w.owner().as(post("/api/v1/returns/" + ret + "/approve"), "{}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.status").value("APPROVED"));
    assertThat(balanceOf(w.retailer())).isEqualTo(90000);
    long before = onHand(w);

    MvcResult received =
        mvc.perform(
                w.manager()
                    .staff()
                    .as(
                        post("/api/v1/returns/" + ret + "/receive"),
                        "{\"warehouseId\":\"" + w.warehouse() + "\"}"))
            .andReturn();
    assertThat(received.getResponse().getStatus())
        .as(received.getResponse().getContentAsString())
        .isEqualTo(200);
    JsonNode result = body(received);
    assertThat(result.get("status").asString()).isEqualTo("RECEIVED");
    // 6 pieces at 37.50 each.
    assertThat(result.get("creditNote").get("amount").get("amountMinor").asLong()).isEqualTo(22500);
    assertThat(result.get("creditNote").get("documentNo").asString()).isEqualTo("CN-000001");
    assertThat(balanceOf(w.retailer())).isEqualTo(67500);
    // Six back on the shelf, two of them written off as damaged.
    assertThat(onHand(w)).isEqualTo(before + 4);
    mvc.perform(w.owner().as(get("/api/v1/returns?status=RECEIVED")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items.length()").value(1));
    assertThat(reconcile(w)).isZero();
  }

  @Test
  void offlineBatchAppliesInOrderAndNeverTwice() throws Exception {
    World w = world();
    String second = retailer(w.owner(), "S-2", w.route());
    String o1 = accepted(w, w.retailer(), 1);
    String o2 = accepted(w, second, 2);
    String tripId = dispatched(w, o1, o2);
    JsonNode d1 = deliveryOf(w, tripId, o1);
    JsonNode d2 = deliveryOf(w, tripId, o2);
    String line1 = d1.get("lines").get(0).get("orderLineId").asString();
    Instant base = Instant.now().minusSeconds(3600);
    String k1 = key();
    String k2 = key();
    String k3 = key();
    String k4 = key();
    String k5 = key();
    String confirmed =
        "{\"idempotencyKey\":\"%s\",\"sequence\":2,\"type\":\"CONFIRM\",\"deliveryId\":\"%s\",\"occurredAt\":\"%s\","
                .formatted(k1, d1.get("id").asString(), base.plusSeconds(10))
            + "\"lines\":[{\"orderLineId\":\""
            + line1
            + "\",\"deliveredBase\":24}]}";
    String failed =
        "{\"idempotencyKey\":\"%s\",\"sequence\":3,\"type\":\"FAIL\",\"deliveryId\":\"%s\",\"occurredAt\":\"%s\",\"reason\":\"SHOP_CLOSED\"}"
            .formatted(k2, d2.get("id").asString(), base.plusSeconds(20));
    String collected =
        "{\"idempotencyKey\":\"%s\",\"sequence\":4,\"type\":\"COLLECT\",\"occurredAt\":\"%s\",\"retailerId\":\"%s\",\"amount\":{\"amountMinor\":50000,\"currency\":\"BDT\"},\"method\":\"CASH\"}"
            .formatted(k3, base.plusSeconds(30), w.retailer());
    String returned =
        "{\"idempotencyKey\":\"%s\",\"sequence\":5,\"type\":\"RETURN\",\"deliveryId\":\"%s\",\"occurredAt\":\"%s\","
                .formatted(k4, d1.get("id").asString(), base.plusSeconds(40))
            + "\"lines\":[{\"orderLineId\":\""
            + line1
            + "\",\"quantityBase\":2,\"condition\":\"DAMAGED\",\"reason\":\"Leaking\"}]}";
    String duplicateConfirm =
        "{\"idempotencyKey\":\"%s\",\"sequence\":6,\"type\":\"CONFIRM\",\"deliveryId\":\"%s\",\"occurredAt\":\"%s\","
                .formatted(k5, d1.get("id").asString(), base.plusSeconds(50))
            + "\"lines\":[{\"orderLineId\":\""
            + line1
            + "\",\"deliveredBase\":24}]}";
    // Sent out of order on purpose: the server applies them by occurredAt.
    String batch =
        "{\"deviceId\":\"pwa-test\",\"actions\":["
            + String.join(",", returned, duplicateConfirm, collected, failed, confirmed)
            + "]}";

    MvcResult first =
        mvc.perform(w.driver().staff().as(post("/api/v1/deliveries/sync"), batch)).andReturn();
    assertThat(first.getResponse().getStatus())
        .as(first.getResponse().getContentAsString())
        .isEqualTo(200);
    JsonNode results = body(first).get("results");
    assertThat(results.size()).isEqualTo(5);
    assertThat(results.get(0).get("idempotencyKey").asString()).isEqualTo(k1);
    assertThat(results.get(0).get("outcome").asString()).isEqualTo("APPLIED");
    assertThat(results.get(0).get("delivery").get("status").asString()).isEqualTo("DELIVERED");
    assertThat(results.get(0).get("invoice").get("amount").get("amountMinor").asLong())
        .isEqualTo(90000);
    assertThat(results.get(1).get("outcome").asString()).isEqualTo("APPLIED");
    assertThat(results.get(1).get("orderStatus").asString()).isEqualTo("DELIVERY_FAILED");
    assertThat(results.get(2).get("paymentId").asString()).isNotBlank();
    assertThat(results.get(3).get("returnId").asString()).isNotBlank();
    assertThat(results.get(4).get("outcome").asString()).isEqualTo("REJECTED");
    assertThat(results.get(4).get("httpStatus").asInt()).isEqualTo(409);
    assertThat(results.get(4).get("problem").get("code").asString())
        .isEqualTo("DELIVERY_INVALID_TRANSITION");
    assertThat(results.get(4).get("serverState").get("status").asString()).isEqualTo("DELIVERED");
    assertThat(balanceOf(w.retailer())).isEqualTo(90000);
    String payment =
        fixtures
            .superuser()
            .sql("SELECT status FROM core.payments WHERE tenant_id = :t")
            .param("t", w.owner().tenant().id())
            .query(String.class)
            .single();
    assertThat(payment).isEqualTo("PENDING_VERIFICATION");

    // The same batch again changes nothing: applied actions come back as DUPLICATE.
    MvcResult resend =
        mvc.perform(w.driver().staff().as(post("/api/v1/deliveries/sync"), batch)).andReturn();
    JsonNode again = body(resend).get("results");
    assertThat(again.get(0).get("outcome").asString()).isEqualTo("DUPLICATE");
    assertThat(again.get(1).get("outcome").asString()).isEqualTo("DUPLICATE");
    assertThat(again.get(2).get("outcome").asString()).isEqualTo("DUPLICATE");
    assertThat(again.get(3).get("outcome").asString()).isEqualTo("DUPLICATE");
    assertThat(again.get(4).get("outcome").asString()).isEqualTo("REJECTED");
    assertThat(balanceOf(w.retailer())).isEqualTo(90000);
    assertThat(
            fixtures
                .superuser()
                .sql("SELECT count(*) FROM core.payments WHERE tenant_id = :t")
                .param("t", w.owner().tenant().id())
                .query(Long.class)
                .single())
        .isEqualTo(1);

    // A key reused for different content is refused.
    String reused =
        "{\"actions\":[{\"idempotencyKey\":\"%s\",\"type\":\"CONFIRM\",\"deliveryId\":\"%s\",\"occurredAt\":\"%s\",\"lines\":[{\"orderLineId\":\"%s\",\"deliveredBase\":12,\"shortBase\":12}]}]}"
            .formatted(k1, d1.get("id").asString(), base.plusSeconds(10), line1);
    JsonNode reusedResult =
        body(mvc.perform(w.driver().staff().as(post("/api/v1/deliveries/sync"), reused))
                .andReturn())
            .get("results")
            .get(0);
    assertThat(reusedResult.get("outcome").asString()).isEqualTo("REJECTED");
    assertThat(reusedResult.get("problem").get("code").asString())
        .isEqualTo("IDEMPOTENCY_KEY_REUSED");

    // Other staff cannot sync; too many actions is a batch error.
    mvc.perform(w.picker().staff().as(post("/api/v1/deliveries/sync"), batch))
        .andExpect(status().isForbidden());
    StringBuilder many = new StringBuilder("{\"actions\":[");
    for (int i = 0; i < 101; i++) {
      many.append(i == 0 ? "" : ",")
          .append("{\"idempotencyKey\":\"x")
          .append(i)
          .append("\",\"type\":\"FAIL\",\"occurredAt\":\"")
          .append(base)
          .append("\"}");
    }
    mvc.perform(w.driver().staff().as(post("/api/v1/deliveries/sync"), many + "]}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("SYNC_BATCH_TOO_LARGE"));

    // Back at the warehouse: the return recorded at the door must be decided at check-in.
    mvc.perform(w.driver().staff().as(post("/api/v1/delivery-trips/" + tripId + "/mark-returned")))
        .andExpect(status().isOk());
    String returnId = body(first).get("results").get(3).get("returnId").asString();
    MvcResult missing =
        mvc.perform(
                w.manager()
                    .staff()
                    .as(
                        post("/api/v1/delivery-trips/" + tripId + "/check-in")
                            .header("Idempotency-Key", key()),
                        "{\"lines\":[{\"productId\":\"" + w.product() + "\",\"countedBase\":48}]}"))
            .andReturn();
    assertThat(missing.getResponse().getStatus()).isEqualTo(422);
    assertThat(body(missing).get("code").asString()).isEqualTo("TRIP_CHECK_IN_INCOMPLETE");
    assertThat(body(missing).get("data").get("missingReturnIds").get(0).asString())
        .isEqualTo(returnId);
    JsonNode visit =
        body(mvc.perform(w.manager().staff().as(get("/api/v1/returns/" + returnId))).andReturn());
    String returnLine = visit.get("lines").get(0).get("id").asString();
    long before = onHand(w);
    MvcResult closed =
        mvc.perform(
                w.manager()
                    .staff()
                    .as(
                        post("/api/v1/delivery-trips/" + tripId + "/check-in")
                            .header("Idempotency-Key", key()),
                        "{\"lines\":[{\"productId\":\""
                            + w.product()
                            + "\",\"countedBase\":48}],\"returns\":[{\"returnId\":\""
                            + returnId
                            + "\",\"decision\":\"APPROVE\",\"lines\":[{\"returnLineId\":\""
                            + returnLine
                            + "\",\"condition\":\"GOOD\"}]}]}"))
            .andReturn();
    assertThat(closed.getResponse().getStatus())
        .as(closed.getResponse().getContentAsString())
        .isEqualTo(200);
    assertThat(body(closed).get("status").asString()).isEqualTo("CLOSED");
    JsonNode decided =
        body(mvc.perform(w.manager().staff().as(get("/api/v1/returns/" + returnId))).andReturn());
    assertThat(decided.get("status").asString()).isEqualTo("RECEIVED");
    assertThat(decided.get("lines").get(0).get("condition").asString()).isEqualTo("GOOD");
    // 48 counted back from the failed stop plus 2 good pieces returned at the door.
    assertThat(onHand(w)).isEqualTo(before + 50);
    // 2 pieces at 37.50 are credited against the 900.00 invoice and the 500.00 collection waits.
    assertThat(balanceOf(w.retailer())).isEqualTo(90000 - 7500);
    assertThat(reconcile(w)).isZero();
    mvc.perform(w.manager().staff().as(get("/api/v1/delivery-trips/" + tripId)))
        .andExpect(status().isOk())
        .andExpect(header().exists("ETag"));
  }

  @Test
  void collectionsRejectBadMethodsAndAmounts() throws Exception {
    World w = world();
    String order = accepted(w, w.retailer(), 1);
    dispatched(w, order);
    String when = Instant.now().toString();
    String base =
        "{\"retailerId\":\""
            + w.retailer()
            + "\",\"amount\":{\"amountMinor\":%d,\"currency\":\"BDT\"},\"method\":\"%s\"";
    MvcResult bank =
        mvc.perform(
                w.driver()
                    .staff()
                    .as(
                        post("/api/v1/payments/collections").header("Idempotency-Key", key()),
                        base.formatted(1000, "BANK_TRANSFER")
                            + ",\"collectedAt\":\""
                            + when
                            + "\"}"))
            .andReturn();
    assertThat(bank.getResponse().getStatus()).isEqualTo(422);
    assertThat(body(bank).get("code").asString()).isEqualTo("PAYMENT_METHOD_NOT_ALLOWED");
    MvcResult zero =
        mvc.perform(
                w.driver()
                    .staff()
                    .as(
                        post("/api/v1/payments/collections").header("Idempotency-Key", key()),
                        base.formatted(0, "CASH") + ",\"collectedAt\":\"" + when + "\"}"))
            .andReturn();
    assertThat(zero.getResponse().getStatus()).isEqualTo(422);
    assertThat(body(zero).get("code").asString()).isEqualTo("PAYMENT_AMOUNT_INVALID");
    MvcResult ok =
        mvc.perform(
                w.driver()
                    .staff()
                    .as(
                        post("/api/v1/payments/collections").header("Idempotency-Key", key()),
                        base.formatted(25000, "CHEQUE")
                            + ",\"reference\":\"CHQ-77\",\"collectedAt\":\""
                            + when
                            + "\"}"))
            .andReturn();
    assertThat(ok.getResponse().getStatus()).isEqualTo(201);
    assertThat(body(ok).get("status").asString()).isEqualTo("PENDING_VERIFICATION");
    assertThat(body(ok).get("source").asString()).isEqualTo("FIELD");
    assertThat(body(ok).get("collectedBy").asString()).isEqualTo(w.driver().id());
    assertThat(balanceOf(w.retailer())).isZero();
    // Warehouse staff do not collect cash.
    mvc.perform(
            w.picker()
                .staff()
                .as(
                    post("/api/v1/payments/collections").header("Idempotency-Key", key()),
                    base.formatted(1000, "CASH") + ",\"collectedAt\":\"" + when + "\"}"))
        .andExpect(status().isForbidden());
  }
}
