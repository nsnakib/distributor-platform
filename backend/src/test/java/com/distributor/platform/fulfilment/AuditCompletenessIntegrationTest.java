package com.distributor.platform.fulfilment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;

/**
 * BE-7.03: every state change is audited, exactly once. After a full day's flow (set-up, order,
 * pick, dispatch) each row of the business tables that people create through the API has an audit
 * entry, and no request wrote the same entry twice.
 */
class AuditCompletenessIntegrationTest extends FulfilmentWorld {

  private long entries(UUID tenant, String table, String entityType) {
    return fixtures
        .superuser()
        .sql(
            "SELECT count(*) FROM core."
                + table
                + " t WHERE t.tenant_id = :tenant AND NOT EXISTS (SELECT 1 FROM core.audit_log a"
                + " WHERE a.entity_id = t.id AND a.entity_type = :type)")
        .param("tenant", tenant)
        .param("type", entityType)
        .query(Long.class)
        .single();
  }

  @Test
  void everyChangeIsAuditedExactlyOnce() throws Exception {
    World w = world();
    String order = accepted(w, w.retailer(), 1);
    packInFull(w, order);
    MvcResult trip = plan(w, w.route(), order);
    assertThat(trip.getResponse().getStatus()).isEqualTo(201);
    String tripId = body(trip).get("id").asString();
    mvc.perform(
            w.manager()
                .staff()
                .as(
                    post("/api/v1/delivery-trips/" + tripId + "/dispatch")
                        .header("Idempotency-Key", UUID.randomUUID().toString())))
        .andReturn();

    // Rows created through the API that have no audit entry of their own type.
    List<String> missing = new java.util.ArrayList<>();
    String[][] tables = {
      {"warehouses", "warehouse"},
      {"routes", "route"},
      {"retailers", "retailer"},
      {"products", "product"},
      {"price_lists", "price_list"},
      {"orders", "order"},
      {"pick_tasks", "pick_task"},
      {"delivery_trips", "delivery_trip"},
    };
    for (String[] t : tables) {
      long without = entries(w.owner().tenant().id(), t[0], t[1]);
      if (without > 0) {
        missing.add(t[0] + ": " + without + " rows without an audit entry of type " + t[1]);
      }
    }
    assertThat(missing).as("rows without audit").isEmpty();

    // Exactly once: the same action on the same entity in the same request is never written twice.
    long duplicates =
        fixtures
            .superuser()
            .sql(
                "SELECT count(*) FROM (SELECT 1 FROM core.audit_log WHERE request_id IS NOT NULL"
                    + " AND tenant_id = :tenant GROUP BY entity_id, action, request_id HAVING count(*) > 1) d")
            .param("tenant", w.owner().tenant().id())
            .query(Long.class)
            .single();
    assertThat(duplicates).isZero();
  }
}
