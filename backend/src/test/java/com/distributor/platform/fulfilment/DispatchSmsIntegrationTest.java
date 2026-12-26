package com.distributor.platform.fulfilment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.distributor.platform.reporting.application.OutboxRelayJob;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * BE-7.05 (D31): the retailer gets one SMS when their trip is dispatched, only if the tenant opted
 * in.
 */
class DispatchSmsIntegrationTest extends FulfilmentWorld {

  @Autowired private OutboxRelayJob relay;

  private void dispatchOne(World w, String order) throws Exception {
    packInFull(w, order);
    String trip = body(plan(w, w.route(), order)).get("id").asString();
    mvc.perform(
            w.manager()
                .staff()
                .as(
                    post("/api/v1/delivery-trips/" + trip + "/dispatch")
                        .header("Idempotency-Key", UUID.randomUUID().toString())))
        .andReturn();
  }

  private void relay(World w) {
    runner.runForTenant("test-relay", w.owner().tenant().id(), t -> relay.relayTenant());
  }

  @Test
  void aDispatchedTripTextsTheRetailerOnceAndOnlyWhenEnabled() throws Exception {
    World w = world();
    fixtures
        .superuser()
        .sql("UPDATE core.retailers SET phone_e164 = '+8801700000001' WHERE id = :id")
        .param("id", UUID.fromString(w.retailer()))
        .update();

    // Off by default: nothing is sent.
    String first = accepted(w, w.retailer(), 1);
    dispatchOne(w, first);
    sms.clear();
    relay(w);
    assertThat(sms.sent()).isEmpty();

    // Turned on: the next dispatched trip texts the retailer once, even if the relay runs again.
    fixtures
        .superuser()
        .sql("UPDATE core.tenant_settings SET dispatch_sms_enabled = true WHERE tenant_id = :t")
        .param("t", w.owner().tenant().id())
        .update();
    String second = accepted(w, w.retailer(), 2);
    dispatchOne(w, second);
    relay(w);
    relay(w);
    assertThat(sms.sent()).hasSize(1);
    assertThat(sms.sent().get(0).phone()).isEqualTo("+8801700000001");
    assertThat(sms.sent().get(0).text()).contains("on its way");

    // The daily cap stops further messages.
    fixtures
        .superuser()
        .sql("UPDATE core.tenant_settings SET sms_daily_cap_count = 1 WHERE tenant_id = :t")
        .param("t", w.owner().tenant().id())
        .update();
    String third = accepted(w, w.retailer(), 3);
    dispatchOne(w, third);
    relay(w);
    assertThat(sms.sent()).hasSize(1);
    assertThat(
            fixtures
                .superuser()
                .sql(
                    "SELECT count(*) FROM core.sms_messages WHERE last_error = 'DAILY_CAP_REACHED'")
                .query(Long.class)
                .single())
        .isEqualTo(1);
  }
}
