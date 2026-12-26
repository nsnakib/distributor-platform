package com.distributor.platform.orders.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.orders.domain.OrderStatus;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Moves an order through the fulfilment part of the state machine (picking, packing, dispatch). The
 * caller has already locked the order row; this checks the transition table, writes the status, one
 * history row and one audit entry.
 */
@Service
public class OrderLifecycle {

  private final JdbcClient jdbc;
  private final AuditWriter audit;

  public OrderLifecycle(JdbcClient jdbc, AuditWriter audit) {
    this.jdbc = jdbc;
    this.audit = audit;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void move(
      UUID orderId,
      OrderStatus from,
      OrderStatus.Action action,
      CurrentUser actor,
      @Nullable String reason) {
    OrderStatus to =
        from.after(action)
            .orElseThrow(() ->
                ApiException.withData(
                    ErrorCode.ORDER_INVALID_TRANSITION, Map.of("currentStatus", from.name())));
    int changed =
        jdbc.sql(
                "UPDATE core.orders SET status = :to,"
                    + " dispatched_at = CASE WHEN :to = 'DISPATCHED' THEN now() ELSE dispatched_at END,"
                    + " status_reason = CASE WHEN :to = 'DELIVERY_FAILED' THEN CAST(:reason AS text) ELSE status_reason END,"
                    + " updated_at = now(), updated_by = :actor, version = version + 1"
                    + " WHERE id = :id AND status = :from")
            .param("to", to.name())
            .param("reason", reason == null ? "Delivery failed" : reason)
            .param("actor", actor.id())
            .param("id", orderId)
            .param("from", from.name())
            .update();
    if (changed == 0) {
      throw ApiException.withData(
          ErrorCode.ORDER_INVALID_TRANSITION, Map.of("currentStatus", from.name()));
    }
    jdbc.sql(
            "INSERT INTO core.order_status_history (id, tenant_id, order_id, from_status, to_status, actor_type,"
                + " actor_id, reason, hold_reasons, request_id) VALUES (:id, :t, :order, :from, :to, 'USER', :actor,"
                + " :reason, CAST(:holds AS text[]), :request)")
        .param("id", Ids.newId())
        .param("t", TenantContext.requireTenantId())
        .param("order", orderId)
        .param("from", from.name())
        .param("to", to.name())
        .param("actor", actor.id())
        .param("reason", reason)
        .param("holds", new String[0])
        .param("request", TenantContext.current().map(TenantContext.Values::requestId).orElse(null))
        .update();
    audit.record(
        AuditWriter.Actor.user(actor.id()),
        "order." + to.name().toLowerCase(java.util.Locale.ROOT),
        "order",
        orderId,
        Map.of("status", from.name()),
        Map.of("status", to.name()),
        reason,
        null);
  }

  /** Statuses of the orders, locked in id order so two callers cannot deadlock. */
  @Transactional(propagation = Propagation.MANDATORY)
  public Map<UUID, OrderStatus> lockAll(List<UUID> orderIds) {
    Map<UUID, OrderStatus> out = new java.util.LinkedHashMap<>();
    jdbc.sql("SELECT id, status FROM core.orders WHERE id = ANY(:ids) ORDER BY id FOR UPDATE")
        .param("ids", orderIds.toArray(UUID[]::new))
        .query((rs, n) -> {
          out.put(UUID.fromString(rs.getString("id")), OrderStatus.valueOf(rs.getString("status")));
          return null;
        })
        .list();
    return out;
  }
}
