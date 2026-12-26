package com.distributor.platform.stock.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.messaging.Outbox;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Stock adjustment requests and their four-eyes approval (D30, D45). */
@Service
public class AdjustmentService {

  private static final Set<String> REASONS = Set.of("DAMAGED", "EXPIRED", "LOST", "FOUND", "OTHER");
  private static final Set<String> LIST_PARAMS =
      Set.of("status", "warehouseId", "requestedById", "limit", "cursor");
  private static final String COLUMNS =
      "id, warehouse_id, product_id, direction, qty_base, reason, reason_text, system_qty, counted_qty, status,"
          + " self_approved, requested_by, approved_by, decided_at, created_at, stock_count_line_id, version";

  private record Row(
      UUID id,
      String direction,
      long qty,
      UUID warehouse,
      UUID product,
      String reason,
      @Nullable String text,
      String status,
      UUID requestedBy,
      @Nullable UUID countLine) {}

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final StockService stock;
  private final AuditWriter audit;
  private final Outbox outbox;
  private final KeysetCursor cursors;

  public AdjustmentService(
      JdbcClient jdbc,
      JsonMapper json,
      StockService stock,
      AuditWriter audit,
      Outbox outbox,
      KeysetCursor cursors) {
    this.jdbc = jdbc;
    this.json = json;
    this.stock = stock;
    this.audit = audit;
    this.outbox = outbox;
    this.cursors = cursors;
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    params.keySet().stream()
        .filter(n -> !LIST_PARAMS.contains(n))
        .findFirst()
        .ifPresent(n -> {
          throw ApiException.validation(
              FieldError.atParameter(n, "UNKNOWN_FIELD", "This filter does not exist."));
        });
    int limit;
    try {
      limit =
          Limits.pageSize(
              params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
    Where where = new Where().and("true");
    String status = params.get("status");
    if (status != null) {
      if (!Set.of("PENDING", "APPROVED", "REJECTED").contains(status)) {
        throw ApiException.validation(FieldError.atParameter("status", "INVALID_VALUE", null));
      }
      where.and("status = ?", status);
    }
    uuidParam(params, "warehouseId", "warehouse_id", where);
    uuidParam(params, "requestedById", "requested_by", where);
    String fingerprint = "adj|" + status + params.get("warehouseId") + params.get("requestedById");
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      where.and("id < ?", cursors.decode(cursor, fingerprint, 0).id());
    }
    List<ObjectNode> rows =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT "
                        + COLUMNS
                        + " FROM core.stock_adjustment_requests WHERE "
                        + where.sql()
                        + " ORDER BY id DESC LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> view(rs))
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      next =
          cursors.encode(
              List.of(),
              UUID.fromString(rows.get(rows.size() - 1).get("id").asString()),
              fingerprint);
    }
    return new Page<>(rows, next);
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode get(UUID id) {
    return load(id);
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_ADJUST_REQUEST + "')")
  @Transactional
  public ObjectNode request(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    List<FieldError> errors = new ArrayList<>();
    body.propertyNames()
        .forEach(name -> {
          if (!List.of("warehouseId", "productId", "quantityBase", "reason", "note")
              .contains(name)) {
            errors.add(FieldError.atPointer("/" + name, "UNKNOWN_PROPERTY", null));
          }
        });
    UUID warehouse = uuid(body.path("warehouseId"), "/warehouseId", errors);
    UUID product = uuid(body.path("productId"), "/productId", errors);
    JsonNode qty = body.path("quantityBase");
    if (!qty.isIntegralNumber() || qty.asLong() == 0) {
      errors.add(
          FieldError.atPointer(
              "/quantityBase",
              qty.isMissingNode() ? "REQUIRED" : "INVALID_FORMAT",
              "Use a whole number that is not zero (negative removes stock)."));
    }
    String reason = body.path("reason").isString() ? body.path("reason").asString() : "";
    if (!REASONS.contains(reason)) {
      errors.add(
          FieldError.atPointer(
              "/reason",
              reason.isEmpty() ? "REQUIRED" : "INVALID_VALUE",
              "One of " + String.join(", ", REASONS.stream().sorted().toList()) + "."));
    }
    String note = body.path("note").isString() ? body.path("note").asString().trim() : "";
    if (note.isEmpty()) {
      errors.add(FieldError.atPointer("/note", "REQUIRED", null));
    } else if (note.length() > 500) {
      errors.add(FieldError.atPointer("/note", "MAX_LENGTH", null));
    }
    if (errors.isEmpty() && warehouse != null && product != null) {
      boolean ok =
          jdbc.sql(
                  "SELECT EXISTS (SELECT 1 FROM core.warehouses WHERE id = :w AND status = 'ACTIVE')"
                      + " AND EXISTS (SELECT 1 FROM core.products WHERE id = :p)")
              .param("w", warehouse)
              .param("p", product)
              .query(Boolean.class)
              .single();
      if (!ok) {
        errors.add(
            FieldError.atPointer(
                "/warehouseId", "INVALID_REFERENCE", "The warehouse or product does not exist."));
      }
    }
    if (!errors.isEmpty() || warehouse == null || product == null) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    UUID id = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.stock_adjustment_requests (id, tenant_id, warehouse_id, product_id, direction, qty_base,"
                + " reason, reason_text, requested_by, created_by, updated_by) VALUES (:id, :t, :w, :p, :dir, :qty,"
                + " :reason, :text, :actor, :actor, :actor)")
        .param("id", id)
        .param("t", TenantContext.requireTenantId())
        .param("w", warehouse)
        .param("p", product)
        .param("dir", qty.asLong() > 0 ? "IN" : "OUT")
        .param("qty", Math.abs(qty.asLong()))
        .param("reason", reason)
        .param("text", note)
        .param("actor", caller.id())
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "stock_adjustment.requested",
        "stock_adjustment",
        id,
        null,
        Map.of("reason", reason, "quantityBase", qty.asLong()),
        null,
        null);
    outbox.publish(
        "stock_adjustment",
        id,
        "stock_adjustment.requested.v1",
        Map.of(
            "actorId", caller.id().toString(),
            "reason", reason,
            "quantityBase", Math.abs(qty.asLong())));
    return load(id);
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_ADJUST_APPROVE + "')")
  @Transactional
  public ObjectNode approve(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    Row row = lock(id);
    boolean self = row.requestedBy().equals(caller.id());
    if (self && anotherApprover(caller.id())) {
      throw new ApiException(ErrorCode.ADJUSTMENT_SELF_APPROVAL);
    }
    UUID movement =
        stock.adjust(
            row.warehouse(),
            row.product(),
            row.qty(),
            row.direction().equals("IN"),
            new StockService.Ref("ADJUSTMENT_REQUEST", id),
            row.reason() + (row.text() == null ? "" : ": " + row.text()),
            AuditWriter.Actor.user(caller.id()),
            caller.id());
    OffsetDateTime movementAt =
        jdbc.sql("SELECT created_at FROM core.stock_movements WHERE id = :id")
            .param("id", movement)
            .query((rs, n) -> rs.getObject(1, OffsetDateTime.class))
            .single();
    jdbc.sql(
            "UPDATE core.stock_adjustment_requests SET status = 'APPROVED', approved_by = :actor, decided_at = now(),"
                + " self_approved = :self, movement_id = :movement, movement_created_at = :at, updated_at = now(),"
                + " updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("self", self)
        .param("movement", movement)
        .param("at", movementAt)
        .param("id", id)
        .update();
    if (Set.of("DAMAGED", "LOST", "CYCLE_COUNT").contains(row.reason())) {
      jdbc.sql(
              "INSERT INTO core.discrepancies (id, tenant_id, discrepancy_type, ref_type, ref_id, warehouse_id,"
                  + " product_id, qty_base, reason, created_by, updated_by) VALUES (:id, :t, 'ADJUSTMENT',"
                  + " 'ADJUSTMENT_REQUEST', :ref, :w, :p, :qty, :reason, :actor, :actor)")
          .param("id", Ids.newId())
          .param("t", TenantContext.requireTenantId())
          .param("ref", id)
          .param("w", row.warehouse())
          .param("p", row.product())
          .param("qty", row.direction().equals("IN") ? row.qty() : -row.qty())
          .param("reason", row.reason())
          .param("actor", caller.id())
          .update();
    }
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "stock_adjustment.approved",
        "stock_adjustment",
        id,
        Map.of("status", "PENDING"),
        Map.of("status", "APPROVED", "selfApproved", self),
        null,
        null);
    closeCountIfDone(row.countLine());
    return load(id);
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_ADJUST_APPROVE + "')")
  @Transactional
  public ObjectNode reject(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Row row = lock(id);
    String reason = body.path("reason").isString() ? body.path("reason").asString().trim() : "";
    if (reason.isEmpty()) {
      throw ApiException.validation(FieldError.atPointer("/reason", "REQUIRED", null));
    }
    jdbc.sql(
            "UPDATE core.stock_adjustment_requests SET status = 'REJECTED', approved_by = :actor, decided_at = now(),"
                + " updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "stock_adjustment.rejected",
        "stock_adjustment",
        id,
        Map.of("status", "PENDING"),
        Map.of("status", "REJECTED"),
        reason,
        null);
    closeCountIfDone(row.countLine());
    return load(id);
  }

  private Row lock(UUID id) {
    Row row =
        jdbc.sql(
                "SELECT id, direction, qty_base, warehouse_id, product_id, reason, reason_text, status, requested_by,"
                    + " stock_count_line_id FROM core.stock_adjustment_requests WHERE id = :id FOR UPDATE")
            .param("id", id)
            .query((rs, n) ->
                new Row(
                    UUID.fromString(rs.getString("id")),
                    rs.getString("direction"),
                    rs.getLong("qty_base"),
                    UUID.fromString(rs.getString("warehouse_id")),
                    UUID.fromString(rs.getString("product_id")),
                    rs.getString("reason"),
                    rs.getString("reason_text"),
                    rs.getString("status"),
                    UUID.fromString(rs.getString("requested_by")),
                    rs.getString("stock_count_line_id") == null
                        ? null
                        : UUID.fromString(rs.getString("stock_count_line_id"))))
            .optional()
            .orElseThrow(ApiException::notFound);
    if (!row.status().equals("PENDING")) {
      throw new ApiException(ErrorCode.ADJUSTMENT_INVALID_TRANSITION);
    }
    return row;
  }

  /** D45: a requester may approve their own request only when nobody else can. */
  private boolean anotherApprover(UUID requester) {
    String[] roles =
        Arrays.stream(Role.values())
            .filter(r -> Permissions.of(r).contains(Permissions.STOCK_ADJUST_APPROVE))
            .map(Role::name)
            .toArray(String[]::new);
    return jdbc.sql(
            "SELECT EXISTS (SELECT 1 FROM core.user_roles r JOIN core.users u ON u.id = r.user_id"
                + " WHERE r.role = ANY (:roles) AND u.status = 'ACTIVE' AND u.id <> :me)")
        .param("roles", roles)
        .param("me", requester)
        .query(Boolean.class)
        .single();
  }

  private void closeCountIfDone(@Nullable UUID countLine) {
    if (countLine == null) {
      return;
    }
    jdbc.sql(
            "UPDATE core.stock_counts c SET status = 'CLOSED', closed_at = now(), updated_at = now(), version = version + 1"
                + " WHERE c.status = 'SUBMITTED' AND c.id = (SELECT stock_count_id FROM core.stock_count_lines WHERE id = :line)"
                + " AND NOT EXISTS (SELECT 1 FROM core.stock_adjustment_requests r JOIN core.stock_count_lines l"
                + " ON l.id = r.stock_count_line_id WHERE l.stock_count_id = c.id AND r.status = 'PENDING')")
        .param("line", countLine)
        .update();
  }

  private ObjectNode load(UUID id) {
    return jdbc.sql("SELECT " + COLUMNS + " FROM core.stock_adjustment_requests WHERE id = :id")
        .param("id", id)
        .query((rs, n) -> view(rs))
        .optional()
        .orElseThrow(ApiException::notFound);
  }

  private ObjectNode view(ResultSet rs) throws SQLException {
    ObjectNode node = json.createObjectNode();
    node.put("id", rs.getString("id"));
    node.put("warehouseId", rs.getString("warehouse_id"));
    node.put("productId", rs.getString("product_id"));
    node.put("direction", rs.getString("direction"));
    node.put("quantityBase", rs.getLong("qty_base"));
    node.put("reason", rs.getString("reason"));
    StockQueryService.putNullable(node, "note", rs.getString("reason_text"));
    long system = rs.getLong("system_qty");
    if (rs.wasNull()) {
      node.putNull("systemQty");
    } else {
      node.put("systemQty", system);
    }
    long counted = rs.getLong("counted_qty");
    if (rs.wasNull()) {
      node.putNull("countedQty");
    } else {
      node.put("countedQty", counted);
    }
    node.put("status", rs.getString("status"));
    node.put("selfApproved", rs.getBoolean("self_approved"));
    node.put("requestedBy", rs.getString("requested_by"));
    StockQueryService.putNullable(node, "decidedBy", rs.getString("approved_by"));
    OffsetDateTime decided = rs.getObject("decided_at", OffsetDateTime.class);
    StockQueryService.putNullable(
        node, "decidedAt", decided == null ? null : decided.toInstant().toString());
    node.put("createdAt", rs.getObject("created_at", OffsetDateTime.class).toInstant().toString());
    node.put("version", rs.getLong("version"));
    return node;
  }

  private static void uuidParam(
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

  private static @Nullable UUID uuid(JsonNode node, String pointer, List<FieldError> errors) {
    if (node.isMissingNode() || node.isNull()) {
      errors.add(FieldError.atPointer(pointer, "REQUIRED", null));
      return null;
    }
    try {
      return UUID.fromString(node.asString());
    } catch (IllegalArgumentException e) {
      errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", null));
      return null;
    }
  }
}
