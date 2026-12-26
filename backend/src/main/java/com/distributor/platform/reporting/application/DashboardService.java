package com.distributor.platform.reporting.application;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.TenantContext;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Owner and manager dashboard (BE-7.04; D55): today's orders in the tenant's business day, pending
 * work, low stock, receivables totals. Every figure comes from a read-only database function so the
 * query plans are recorded once.
 */
@Service
public class DashboardService {

  /** Base units at or below which a product counts as low on stock. */
  static final long LOW_STOCK_THRESHOLD_BASE = 10;

  private static final int LOW_STOCK_LIMIT = 20;

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final Clock clock;

  public DashboardService(JdbcClient jdbc, JsonMapper json, Clock clock) {
    this.jdbc = jdbc;
    this.json = json;
    this.clock = clock;
  }

  @PreAuthorize("hasAuthority('dashboard.read')")
  @Transactional(readOnly = true)
  public ObjectNode summary(@Nullable UUID warehouseId) {
    CurrentUser caller = CurrentUsers.require();
    if (warehouseId != null) {
      boolean visible =
          caller.roles().contains(Role.OWNER)
              || jdbc.sql(
                      "SELECT EXISTS (SELECT 1 FROM core.user_warehouses WHERE user_id = :u AND warehouse_id = :w)")
                  .param("u", caller.id())
                  .param("w", warehouseId)
                  .query(Boolean.class)
                  .single();
      boolean exists =
          visible
              && jdbc.sql("SELECT EXISTS (SELECT 1 FROM core.warehouses WHERE id = :w)")
                  .param("w", warehouseId)
                  .query(Boolean.class)
                  .single();
      if (!exists) {
        throw ApiException.validation(
            FieldError.atParameter("warehouseId", "NOT_FOUND", "This warehouse does not exist."));
      }
    }
    String zone =
        jdbc.sql("SELECT time_zone FROM core.tenants WHERE id = :t")
            .param("t", TenantContext.requireTenantId())
            .query(String.class)
            .single();
    ZoneId tenantZone = ZoneId.of(zone);
    Instant now = clock.instant();
    LocalDate today = now.atZone(tenantZone).toLocalDate();
    Instant from = today.atStartOfDay(tenantZone).toInstant();
    Instant to = today.plusDays(1).atStartOfDay(tenantZone).toInstant();

    ObjectNode node = json.createObjectNode();
    node.put("generatedAt", now.toString());
    node.put("businessDate", today.toString());
    node.put("timeZone", zone);
    if (warehouseId == null) {
      node.putNull("warehouseId");
    } else {
      node.put("warehouseId", warehouseId.toString());
    }

    String currency =
        jdbc.sql("SELECT currency FROM core.retailer_balances LIMIT 1")
            .query((rs, n) -> rs.getString(1).trim())
            .optional()
            .orElse("BDT");

    ArrayNode byStatus = node.putArray("ordersByStatus");
    long[] totals = {0, 0};
    jdbc.sql("SELECT * FROM core.dashboard_orders_by_status(:from, :to)")
        .param("from", Timestamp.from(from))
        .param("to", Timestamp.from(to))
        .query((rs, n) -> {
          ObjectNode row = byStatus.addObject();
          String status = rs.getString("status");
          long count = rs.getLong("order_count");
          row.put("status", status);
          row.put("count", count);
          ObjectNode total = row.putObject("total");
          total.put("amountMinor", rs.getLong("total_minor"));
          total.put("currency", currency);
          totals[0] += count;
          if (status.equals("DELIVERED") || status.equals("PARTIALLY_DELIVERED")) {
            totals[1] += count;
          }
          return null;
        })
        .list();
    ObjectNode throughput = node.putObject("throughput");
    throughput.put("ordersToday", totals[0]);
    throughput.put("deliveredToday", totals[1]);

    ObjectNode pending = node.putObject("pendingWork");
    jdbc.sql("SELECT * FROM core.dashboard_pending_work()")
        .query((rs, n) -> {
          pending.put(camel(rs.getString("item")), rs.getLong("pending"));
          return null;
        })
        .list();
    node.put("onHold", pending.path("ordersOnHold").asLong());
    node.put("openDiscrepancies", pending.path("openDiscrepancies").asLong());

    ArrayNode low = node.putArray("lowStock");
    var warehouses =
        warehouseId != null
            ? java.util.List.of(warehouseId)
            : jdbc.sql(
                    "SELECT w.id FROM core.warehouses w WHERE w.status = 'ACTIVE'"
                        + (caller.roles().contains(Role.OWNER)
                            ? ""
                            : " AND w.id IN (SELECT uw.warehouse_id FROM core.user_warehouses uw WHERE uw.user_id = :u)")
                        + " ORDER BY w.name")
                .params(
                    caller.roles().contains(Role.OWNER)
                        ? java.util.Map.<String, Object>of()
                        : java.util.Map.<String, Object>of("u", caller.id()))
                .query((rs, n) -> UUID.fromString(rs.getString(1)))
                .list();
    for (UUID warehouse : warehouses) {
      jdbc.sql("SELECT * FROM core.dashboard_low_stock(:w, :threshold, :limit)")
          .param("w", warehouse)
          .param("threshold", LOW_STOCK_THRESHOLD_BASE)
          .param("limit", LOW_STOCK_LIMIT)
          .query((rs, n) -> {
            ObjectNode row = low.addObject();
            row.put("warehouseId", warehouse.toString());
            row.put("productId", rs.getString("product_id"));
            row.put("sku", rs.getString("sku"));
            row.put("name", rs.getString("name"));
            row.put("onHand", rs.getLong("on_hand"));
            row.put("reserved", rs.getLong("reserved"));
            row.put("available", rs.getLong("available"));
            return null;
          })
          .list();
    }

    ObjectNode receivables = node.putObject("receivables");
    receivables.put("currency", currency);
    receivables.put("retailersOwing", 0);
    ObjectNode outstanding = receivables.putObject("totalOutstanding");
    outstanding.put("amountMinor", 0);
    outstanding.put("currency", currency);
    receivables.put("retailersOverLimit", 0);
    receivables.put("pendingPayments", 0);
    ObjectNode pendingMoney = receivables.putObject("pendingPaymentsAmount");
    pendingMoney.put("amountMinor", 0);
    pendingMoney.put("currency", currency);
    jdbc.sql("SELECT * FROM core.dashboard_receivables_summary()")
        .query((rs, n) -> {
          receivables.put("currency", rs.getString("currency").trim());
          receivables.put("retailersOwing", rs.getLong("retailers_owing"));
          outstanding.put("amountMinor", rs.getLong("total_outstanding_minor"));
          outstanding.put("currency", rs.getString("currency").trim());
          receivables.put("retailersOverLimit", rs.getLong("retailers_over_limit"));
          receivables.put("pendingPayments", rs.getLong("pending_payments"));
          pendingMoney.put("amountMinor", rs.getLong("pending_payments_minor"));
          pendingMoney.put("currency", rs.getString("currency").trim());
          return null;
        })
        .list();
    return node;
  }

  private static String camel(String snake) {
    StringBuilder out = new StringBuilder();
    boolean up = false;
    for (int i = 0; i < snake.length(); i++) {
      char c = snake.charAt(i);
      if (c == '_') {
        up = true;
      } else {
        out.append(up ? Character.toUpperCase(c) : c);
        up = false;
      }
    }
    return out.toString();
  }
}
