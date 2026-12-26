package com.distributor.platform.fulfilment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.time.ZoneId;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/**
 * PQ-7.02: the order-to-cash regression pack. One retailer order goes from submission through
 * picking, dispatch and delivery to invoice, a field cash collection, a bank transfer and a
 * statement, and at every step the money, the stock and the ledgers must agree.
 */
class OrderToCashRegressionTest extends FulfilmentWorld {

  private long balance(String retailer) {
    return fixtures
        .superuser()
        .sql("SELECT balance_minor FROM core.retailer_balances WHERE retailer_id = :r")
        .param("r", UUID.fromString(retailer))
        .query(Long.class)
        .single();
  }

  private String today(World w) {
    String zone =
        fixtures
            .superuser()
            .sql("SELECT time_zone FROM core.tenants WHERE id = :t")
            .param("t", w.owner().tenant().id())
            .query(String.class)
            .single();
    return clock.instant().atZone(ZoneId.of(zone)).toLocalDate().toString();
  }

  @Test
  void orderToCashBalancesAtEveryStep() throws Exception {
    World w = world();
    Staff accountant = staff(w.owner().tenant(), "accountant", "ACCOUNTANT");
    String currency =
        fixtures
            .superuser()
            .sql("SELECT currency FROM core.retailer_balances WHERE retailer_id = :r")
            .param("r", UUID.fromString(w.retailer()))
            .query(String.class)
            .single()
            .trim();

    // 1. Order accepted and picked: stock is reserved, nothing is owed yet.
    String order = accepted(w, w.retailer(), 1);
    assertThat(balance(w.retailer())).isZero();
    packInFull(w, order);

    // 2. Trip planned and dispatched.
    String trip = body(plan(w, w.route(), order)).get("id").asString();
    mvc.perform(
            w.manager()
                .staff()
                .as(
                    post("/api/v1/delivery-trips/" + trip + "/dispatch")
                        .header("Idempotency-Key", UUID.randomUUID().toString())))
        .andReturn();
    assertThat(orderStatus(w, order)).isEqualTo("DISPATCHED");

    // 3. The driver delivers it in full: one case of 24 at 900.00 is invoiced.
    JsonNode tripView =
        body(mvc.perform(w.driver().staff().as(get("/api/v1/delivery-trips/" + trip))).andReturn());
    String delivery = tripView.get("deliveries").get(0).get("id").asString();
    JsonNode detail =
        body(mvc.perform(w.driver().staff().as(get("/api/v1/deliveries/" + delivery))).andReturn());
    String line = detail.get("lines").get(0).get("orderLineId").asString();
    MvcResult confirmed =
        mvc.perform(
                w.driver()
                    .staff()
                    .as(
                        post("/api/v1/deliveries/" + delivery + "/confirm")
                            .header("Idempotency-Key", UUID.randomUUID().toString()),
                        "{\"occurredAt\":\""
                            + clock.instant().minusSeconds(30)
                            + "\",\"lines\":[{\"orderLineId\":\""
                            + line
                            + "\",\"deliveredBase\":24,\"shortBase\":0,\"refusedBase\":0}]}"))
            .andReturn();
    assertThat(confirmed.getResponse().getStatus()).isEqualTo(200);
    assertThat(body(confirmed).get("status").asString()).isEqualTo("DELIVERED");
    assertThat(orderStatus(w, order)).isEqualTo("DELIVERED");
    assertThat(balance(w.retailer())).isEqualTo(90000);

    // 4. The driver takes 400.00 cash; it waits for the accountant and changes nothing yet.
    MvcResult cash =
        mvc.perform(
                w.driver()
                    .staff()
                    .as(
                        post("/api/v1/payments/collections")
                            .header("Idempotency-Key", UUID.randomUUID().toString()),
                        "{\"retailerId\":\""
                            + w.retailer()
                            + "\",\"amount\":{\"amountMinor\":40000,\"currency\":\""
                            + currency
                            + "\"},\"method\":\"CASH\",\"collectedAt\":\""
                            + clock.instant().minusSeconds(10)
                            + "\"}"))
            .andReturn();
    assertThat(cash.getResponse().getStatus()).isEqualTo(201);
    assertThat(body(cash).get("status").asString()).isEqualTo("PENDING_VERIFICATION");
    assertThat(balance(w.retailer())).isEqualTo(90000);

    // 5. The accountant verifies it: the balance drops by exactly that amount.
    MvcResult verified =
        mvc.perform(
                accountant.as(
                    post("/api/v1/payments/" + body(cash).get("id").asString() + "/verify")
                        .header("Idempotency-Key", UUID.randomUUID().toString()),
                    "{}"))
            .andReturn();
    assertThat(verified.getResponse().getStatus()).isEqualTo(200);
    assertThat(body(verified).get("status").asString()).isEqualTo("VERIFIED");
    assertThat(balance(w.retailer())).isEqualTo(50000);

    // 6. The accountant records the bank transfer for the rest: the retailer owes nothing.
    MvcResult transfer =
        mvc.perform(
                accountant.as(
                    post("/api/v1/payments")
                        .header("Idempotency-Key", UUID.randomUUID().toString()),
                    "{\"retailerId\":\""
                        + w.retailer()
                        + "\",\"amount\":{\"amountMinor\":50000,\"currency\":\""
                        + currency
                        + "\"},\"method\":\"BANK_TRANSFER\",\"reference\":\"TRX-1001\",\"paidOn\":\""
                        + today(w)
                        + "\"}"))
            .andReturn();
    assertThat(transfer.getResponse().getStatus()).isEqualTo(201);
    assertThat(balance(w.retailer())).isZero();

    // 7. The statement tells the same story and closes at zero.
    JsonNode statement =
        body(
            mvc.perform(
                    accountant.as(
                        get(
                            "/api/v1/retailers/"
                                + w.retailer()
                                + "/statement?from="
                                + today(w)
                                + "&to="
                                + today(w))))
                .andReturn());
    assertThat(statement.get("entries")).hasSize(3);
    assertThat(statement.get("entries").get(0).get("type").asString()).isEqualTo("INVOICE");
    assertThat(statement.get("closing").get("amountMinor").asLong()).isZero();

    // 8. Stock and ledgers still agree: reconciliation finds nothing.
    assertThat(reconcile(w)).isZero();
  }
}
