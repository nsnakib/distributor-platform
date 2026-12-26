package com.distributor.platform.stock.application;

import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Read side of the stock ledger: balances and movements. */
@Service
public class StockQueryService {

  private static final Set<String> BALANCE_PARAMS =
      Set.of("warehouseId", "productId", "categoryId", "lowStock", "q", "limit", "cursor");
  private static final Set<String> MOVEMENT_PARAMS =
      Set.of(
          "warehouseId",
          "productId",
          "type",
          "refType",
          "refId",
          "createdFrom",
          "createdTo",
          "limit",
          "cursor");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;

  public StockQueryService(JdbcClient jdbc, JsonMapper json, KeysetCursor cursors) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> balances(Map<String, String> params) {
    check(params, BALANCE_PARAMS);
    int limit = limit(params);
    Where where = new Where().and("true");
    uuidFilter(params, "warehouseId", "b.warehouse_id", where);
    uuidFilter(params, "productId", "b.product_id", where);
    uuidFilter(params, "categoryId", "p.category_id", where);
    if ("true".equals(params.get("lowStock"))) {
      where.and("b.available <= 0");
    }
    String q = params.get("q");
    if (q != null && !q.isBlank()) {
      String ph =
          where.param(
              "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
      where.and("(p.sku ILIKE " + ph + " OR p.name ILIKE " + ph + ")");
    }
    String fingerprint =
        "balances|"
            + params.get("warehouseId")
            + params.get("productId")
            + params.get("categoryId")
            + params.get("lowStock")
            + q;
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position at = cursors.decode(cursor, fingerprint, 1);
      String w = where.param(UUID.fromString(at.keys().get(0)));
      String pid = where.param(at.id());
      where.and("(b.warehouse_id, b.product_id) > (" + w + ", " + pid + ")");
    }
    List<Row> rows =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT b.warehouse_id, b.product_id, p.sku, p.name, b.on_hand, b.reserved, b.available"
                        + " FROM core.stock_balances b JOIN core.products p ON p.id = b.product_id WHERE "
                        + where.sql()
                        + " ORDER BY b.warehouse_id, b.product_id LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> {
                  ObjectNode node = json.createObjectNode();
                  UUID wh = UUID.fromString(rs.getString("warehouse_id"));
                  UUID product = UUID.fromString(rs.getString("product_id"));
                  node.put("warehouseId", wh.toString());
                  node.put("productId", product.toString());
                  node.put("sku", rs.getString("sku"));
                  node.put("productName", rs.getString("name"));
                  node.put("onHandBase", rs.getLong("on_hand"));
                  node.put("reservedBase", rs.getLong("reserved"));
                  node.put("availableBase", rs.getLong("available"));
                  return new Row(node, wh.toString(), product);
                })
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      Row last = rows.get(rows.size() - 1);
      next = cursors.encode(List.of(last.key()), last.id(), fingerprint);
    }
    return new Page<>(rows.stream().map(Row::node).toList(), next);
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> movements(Map<String, String> params) {
    check(params, MOVEMENT_PARAMS);
    int limit = limit(params);
    Where where = new Where().and("true");
    uuidFilter(params, "warehouseId", "m.warehouse_id", where);
    uuidFilter(params, "productId", "m.product_id", where);
    uuidFilter(params, "refId", "m.ref_id", where);
    String type = params.get("type");
    if (type != null) {
      where.and("m.movement_type = ?", type);
    }
    String refType = params.get("refType");
    if (refType != null) {
      where.and("m.ref_type = ?", refType);
    }
    instantFilter(params, "createdFrom", "m.created_at >= ?", where);
    instantFilter(params, "createdTo", "m.created_at < ?", where);
    String fingerprint =
        "movements|"
            + params.entrySet().stream()
                .filter(e -> !e.getKey().equals("cursor") && !e.getKey().equals("limit"))
                .sorted(Map.Entry.comparingByKey())
                .toList();
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position at = cursors.decode(cursor, fingerprint, 1);
      String ts = where.param(Timestamp.from(Instant.parse(at.keys().get(0))));
      String id = where.param(at.id());
      where.and("(m.created_at, m.id) < (" + ts + ", " + id + ")");
    }
    List<Row> rows =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT m.id, m.created_at, m.warehouse_id, m.product_id, m.movement_type, m.qty_base,"
                        + " m.on_hand_delta, m.reserved_delta, m.ref_type, m.ref_id, m.reason, m.actor_id, m.actor_label"
                        + " FROM core.stock_movements m WHERE "
                        + where.sql()
                        + " ORDER BY m.created_at DESC, m.id DESC LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query(this::movement)
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      Row last = rows.get(rows.size() - 1);
      next = cursors.encode(List.of(last.key()), last.id(), fingerprint);
    }
    return new Page<>(rows.stream().map(Row::node).toList(), next);
  }

  /** Movements of one receipt. */
  @PreAuthorize("hasAuthority('" + Permissions.STOCK_READ + "')")
  @Transactional(readOnly = true)
  public List<ObjectNode> receiptMovements(UUID receiptId) {
    List<ObjectNode> rows =
        jdbc
            .sql(
                "SELECT m.id, m.created_at, m.warehouse_id, m.product_id, m.movement_type, m.qty_base,"
                    + " m.on_hand_delta, m.reserved_delta, m.ref_type, m.ref_id, m.reason, m.actor_id, m.actor_label"
                    + " FROM core.stock_movements m WHERE m.ref_type = 'RECEIPT' AND m.ref_id = :id ORDER BY m.id")
            .param("id", receiptId)
            .query(this::movement)
            .list()
            .stream()
            .map(Row::node)
            .toList();
    if (rows.isEmpty()) {
      throw ApiException.notFound();
    }
    return rows;
  }

  private record Row(ObjectNode node, String key, UUID id) {}

  private Row movement(ResultSet rs, int n) throws SQLException {
    ObjectNode node = json.createObjectNode();
    UUID id = UUID.fromString(rs.getString("id"));
    Instant at = rs.getObject("created_at", OffsetDateTime.class).toInstant();
    node.put("id", id.toString());
    node.put("createdAt", at.toString());
    node.put("warehouseId", rs.getString("warehouse_id"));
    node.put("productId", rs.getString("product_id"));
    node.put("type", rs.getString("movement_type"));
    node.put("quantityBase", rs.getLong("qty_base"));
    node.put("onHandDelta", rs.getLong("on_hand_delta"));
    node.put("reservedDelta", rs.getLong("reserved_delta"));
    putNullable(node, "refType", rs.getString("ref_type"));
    putNullable(node, "refId", rs.getString("ref_id"));
    putNullable(node, "reason", rs.getString("reason"));
    putNullable(
        node,
        "actor",
        rs.getString("actor_id") == null ? rs.getString("actor_label") : rs.getString("actor_id"));
    return new Row(node, at.toString(), id);
  }

  static void putNullable(ObjectNode node, String name, @Nullable String value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value);
    }
  }

  private static void check(Map<String, String> params, Set<String> allowed) {
    List<FieldError> unknown = new ArrayList<>();
    params.keySet().stream()
        .filter(name -> !allowed.contains(name))
        .forEach(name ->
            unknown.add(
                FieldError.atParameter(name, "UNKNOWN_FIELD", "This filter does not exist.")));
    if (!unknown.isEmpty()) {
      throw ApiException.validation(unknown.toArray(FieldError[]::new));
    }
  }

  private static int limit(Map<String, String> params) {
    try {
      return Limits.pageSize(
          params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
  }

  private static void uuidFilter(
      Map<String, String> params, String name, String column, Where where) {
    String raw = params.get(name);
    if (raw != null) {
      try {
        where.and(column + " = ?", UUID.fromString(raw));
      } catch (IllegalArgumentException e) {
        throw ApiException.validation(FieldError.atParameter(name, "INVALID_FORMAT", null));
      }
    }
  }

  private static void instantFilter(
      Map<String, String> params, String name, String clause, Where where) {
    String raw = params.get(name);
    if (raw != null) {
      try {
        where.and(clause, Timestamp.from(Instant.parse(raw)));
      } catch (java.time.format.DateTimeParseException e) {
        throw ApiException.validation(
            FieldError.atParameter(
                name, "INVALID_FORMAT", "Use a UTC time like 2026-12-15T09:30:00Z."));
      }
    }
  }
}
