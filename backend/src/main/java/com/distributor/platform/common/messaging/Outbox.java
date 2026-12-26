package com.distributor.platform.common.messaging;

import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.tenant.TenantContext;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * Transactional outbox (D13): an event is stored with the business change and delivered later by
 * the relay job, so a notification is neither lost nor sent for a change that rolled back. Never
 * put secrets (links, codes) in a payload.
 */
@Component
public class Outbox {

  private final JdbcClient jdbc;
  private final JsonMapper json;

  public Outbox(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  /** Event types look like {@code payment.pending_verification.v1}. */
  @Transactional(propagation = Propagation.MANDATORY)
  public void publish(
      String aggregateType, UUID aggregateId, String eventType, Map<String, ?> payload) {
    jdbc.sql(
            "INSERT INTO core.outbox_events (id, tenant_id, aggregate_type, aggregate_id, event_type, payload)"
                + " VALUES (:id, :tenant, :type, :aggregate, :event, CAST(:payload AS jsonb))")
        .param("id", Ids.newId())
        .param("tenant", TenantContext.requireTenantId())
        .param("type", aggregateType)
        .param("aggregate", aggregateId)
        .param("event", eventType)
        .param("payload", json.writeValueAsString(payload))
        .update();
  }
}
