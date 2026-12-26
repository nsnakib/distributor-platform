package com.distributor.platform.fulfilment.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.orders.application.OrderLifecycle;
import com.distributor.platform.orders.application.OrderService;
import com.distributor.platform.orders.domain.OrderStatus;
import com.distributor.platform.stock.application.StockService;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.node.ObjectNode;

/**
 * Reschedules a failed delivery (BE-6.02): DELIVERY_FAILED goes back to PACKED once the trip has
 * been checked in (the goods are back on the shelf, D24) and the picked quantities are reserved
 * again. The order can then be planned on a new trip, which becomes its next delivery attempt.
 */
@Service
public class RescheduleService {

  private final JdbcClient jdbc;
  private final OrderLifecycle lifecycle;
  private final StockService stock;
  private final OrderService orders;
  private final AuditWriter audit;

  public RescheduleService(
      JdbcClient jdbc,
      OrderLifecycle lifecycle,
      StockService stock,
      OrderService orders,
      AuditWriter audit) {
    this.jdbc = jdbc;
    this.lifecycle = lifecycle;
    this.stock = stock;
    this.orders = orders;
    this.audit = audit;
  }

  @PreAuthorize("hasAuthority('" + Permissions.ORDERS_RESCHEDULE + "')")
  @Transactional
  public ObjectNode reschedule(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    Where where = new Where().and("o.id = ?", id);
    WarehouseScope.limit(where, caller, "o.warehouse_id");
    UUID warehouse =
        jdbc.sql("SELECT o.warehouse_id FROM core.orders o WHERE " + where.sql())
            .params(where.params())
            .query((rs, n) -> UUID.fromString(rs.getString(1)))
            .optional()
            .orElseThrow(ApiException::notFound);
    OrderStatus status = lifecycle.lockAll(List.of(id)).get(id);
    if (status != OrderStatus.DELIVERY_FAILED) {
      throw ApiException.withData(
          ErrorCode.ORDER_INVALID_TRANSITION,
          Map.of("currentStatus", status == null ? "UNKNOWN" : status.name()));
    }
    String tripStatus =
        jdbc.sql(
                "SELECT t.status FROM core.deliveries d JOIN core.delivery_trips t ON t.id = d.trip_id"
                    + " WHERE d.order_id = :o ORDER BY d.attempt_no DESC LIMIT 1")
            .param("o", id)
            .query((rs, n) -> rs.getString(1))
            .single();
    if (!tripStatus.equals("CLOSED")) {
      throw ApiException.withData(
          ErrorCode.ORDER_DELIVERY_RETURN_PENDING, Map.of("tripStatus", tripStatus));
    }
    List<StockService.Need> needs =
        jdbc.sql(
                "SELECT product_id, sum(qty_picked_base) AS qty FROM core.order_lines WHERE order_id = :o"
                    + " GROUP BY product_id HAVING sum(coalesce(qty_picked_base, 0)) > 0")
            .param("o", id)
            .query((rs, n) ->
                new StockService.Need(
                    UUID.fromString(rs.getString("product_id")), rs.getLong("qty")))
            .list();
    if (!needs.isEmpty()) {
      stock.reserve(
          warehouse, needs, new StockService.Ref("ORDER", id), AuditWriter.Actor.user(caller.id()));
    }
    lifecycle.move(id, OrderStatus.DELIVERY_FAILED, OrderStatus.Action.RESCHEDULE, caller, null);
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "order.rescheduled",
        "order",
        id,
        Map.of("status", "DELIVERY_FAILED"),
        Map.of("status", "PACKED"),
        null,
        null);
    return orders.get(id);
  }
}
