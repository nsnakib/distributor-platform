package com.distributor.platform.fulfilment.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.orders.application.OrderLifecycle;
import com.distributor.platform.orders.domain.OrderStatus;
import com.distributor.platform.stock.application.StockService;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Pick tasks (BE-5.01, BE-5.02): one per accepted order. Starting a task moves the order to
 * PICKING; completing it releases what could not be picked, records one SHORT_PICK discrepancy per
 * short line and moves the order to PACKED. Order rows are always locked before task rows, the same
 * order the order service uses, so the two can never deadlock.
 */
@Service
public class PickTaskService {

  private static final Set<String> LIST_PARAMS =
      Set.of("status", "warehouseId", "assigneeId", "routeId", "limit", "cursor");
  private static final Set<String> STATUSES =
      Set.of("PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED");
  private static final Set<String> SHORT_REASONS =
      Set.of("OUT_OF_STOCK", "DAMAGED", "NOT_FOUND", "OTHER");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;
  private final StockService stock;
  private final OrderLifecycle lifecycle;
  private final AuditWriter audit;

  public PickTaskService(
      JdbcClient jdbc,
      JsonMapper json,
      KeysetCursor cursors,
      StockService stock,
      OrderLifecycle lifecycle,
      AuditWriter audit) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
    this.stock = stock;
    this.lifecycle = lifecycle;
    this.audit = audit;
  }

  // ------------------------------------------------------------------------------------------
  // Hooks used by the order service
  // ------------------------------------------------------------------------------------------

  /** Creates the task when an order becomes ACCEPTED. */
  @Transactional(propagation = Propagation.MANDATORY)
  public UUID createFor(UUID orderId, UUID warehouseId, UUID actor) {
    UUID tenant = TenantContext.requireTenantId();
    UUID taskId = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.pick_tasks (id, tenant_id, order_id, warehouse_id, created_by, updated_by)"
                + " VALUES (:id, :t, :order, :w, :actor, :actor)")
        .param("id", taskId)
        .param("t", tenant)
        .param("order", orderId)
        .param("w", warehouseId)
        .param("actor", actor)
        .update();
    List<Object[]> lines =
        jdbc.sql(
                "SELECT id, product_id, qty_ordered_base FROM core.order_lines WHERE order_id = :o ORDER BY line_no")
            .param("o", orderId)
            .query((rs, n) ->
                new Object[] {
                  UUID.fromString(rs.getString("id")),
                  UUID.fromString(rs.getString("product_id")),
                  rs.getLong("qty_ordered_base")
                })
            .list();
    for (Object[] line : lines) {
      jdbc.sql(
              "INSERT INTO core.pick_task_lines (id, tenant_id, pick_task_id, order_id, order_line_id, product_id,"
                  + " qty_to_pick_base, created_by, updated_by) VALUES (:id, :t, :task, :order, :line, :p, :qty,"
                  + " :actor, :actor)")
          .param("id", Ids.newId())
          .param("t", tenant)
          .param("task", taskId)
          .param("order", orderId)
          .param("line", line[0])
          .param("p", line[1])
          .param("qty", line[2])
          .param("actor", actor)
          .update();
    }
    return taskId;
  }

  /**
   * Cancels the order's open task. Goods that were already picked go back on the shelf, which is
   * recorded as the put-away time (D8).
   */
  @Transactional(propagation = Propagation.MANDATORY)
  public void cancelForOrder(UUID orderId, UUID actor) {
    jdbc.sql(
            "UPDATE core.pick_tasks SET put_away_at = CASE WHEN status IN ('IN_PROGRESS','COMPLETED') THEN now() END,"
                + " completed_at = NULL, status = 'CANCELLED', updated_at = now(), updated_by = :actor,"
                + " version = version + 1 WHERE order_id = :order AND status IN ('PENDING','IN_PROGRESS','COMPLETED')")
        .param("actor", actor)
        .param("order", orderId)
        .update();
  }

  // ------------------------------------------------------------------------------------------
  // Reads
  // ------------------------------------------------------------------------------------------

  @PreAuthorize("hasAuthority('" + Permissions.PICKING_PERFORM + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    CurrentUser caller = CurrentUsers.require();
    List<FieldError> unknown = new ArrayList<>();
    params.keySet().stream()
        .filter(name -> !LIST_PARAMS.contains(name))
        .forEach(name ->
            unknown.add(
                FieldError.atParameter(name, "UNKNOWN_FIELD", "This filter does not exist.")));
    if (!unknown.isEmpty()) {
      throw ApiException.validation(unknown.toArray(FieldError[]::new));
    }
    int limit;
    try {
      limit =
          Limits.pageSize(
              params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
    Where where = visible(caller).and("true");
    String status = params.get("status");
    if (status != null) {
      List<String> wanted = List.of(status.split(",", -1));
      if (!STATUSES.containsAll(wanted)) {
        throw ApiException.validation(FieldError.atParameter("status", "INVALID_VALUE", null));
      }
      where.and("t.status = ANY(" + where.param(wanted.toArray(String[]::new)) + ")");
    }
    uuid(params, "warehouseId", "t.warehouse_id", where);
    uuid(params, "routeId", "o.route_id", where);
    String assignee = params.get("assigneeId");
    if (assignee != null) {
      if (assignee.equals("me")) {
        where.and("t.assignee_id = ?", caller.id());
      } else {
        try {
          where.and("t.assignee_id = ?", UUID.fromString(assignee));
        } catch (IllegalArgumentException e) {
          throw ApiException.validation(
              FieldError.atParameter("assigneeId", "INVALID_FORMAT", null));
        }
      }
    }
    String fingerprint =
        "pick|"
            + params.entrySet().stream()
                .filter(e -> !e.getKey().equals("cursor") && !e.getKey().equals("limit"))
                .sorted(Map.Entry.comparingByKey())
                .toList();
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position at = cursors.decode(cursor, fingerprint, 1);
      String ts = where.param(Timestamp.from(Instant.parse(at.keys().get(0))));
      String id = where.param(at.id());
      where.and("(t.created_at, t.id) > (" + ts + ", " + id + ")");
    }
    // Oldest first: the work queue is first in, first out.
    List<Object[]> rows =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT t.id, t.created_at, "
                        + SUMMARY_COLUMNS
                        + SUMMARY_FROM
                        + " WHERE "
                        + where.sql()
                        + " ORDER BY t.created_at, t.id LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) ->
                    new Object[] {
                      summary(rs),
                      rs.getObject("created_at", OffsetDateTime.class).toInstant().toString(),
                      UUID.fromString(rs.getString("id"))
                    })
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      Object[] last = rows.get(rows.size() - 1);
      next = cursors.encode(List.of((String) last[1]), (UUID) last[2], fingerprint);
    }
    return new Page<>(rows.stream().map(r -> (ObjectNode) r[0]).toList(), next);
  }

  @PreAuthorize("hasAuthority('" + Permissions.PICKING_PERFORM + "')")
  @Transactional(readOnly = true)
  public ObjectNode get(UUID id) {
    return view(id, CurrentUsers.require());
  }

  // ------------------------------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------------------------------

  @PreAuthorize("hasAuthority('" + Permissions.PICKING_ASSIGN + "')")
  @Transactional
  public ObjectNode assign(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Locked locked = lock(id, caller);
    unknown(body, Set.of("userId"));
    UUID userId = uuidField(body, "userId");
    if (!Set.of("PENDING", "IN_PROGRESS").contains(locked.status())) {
      throw ApiException.withData(
          ErrorCode.PICK_TASK_INVALID_TRANSITION, Map.of("currentStatus", locked.status()));
    }
    boolean eligible =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.users u WHERE u.id = :u AND u.status = 'ACTIVE'"
                    + " AND u.user_type = 'STAFF' AND (EXISTS (SELECT 1 FROM core.user_warehouses uw"
                    + " WHERE uw.user_id = u.id AND uw.warehouse_id = :w) OR EXISTS (SELECT 1 FROM core.user_roles ur"
                    + " WHERE ur.user_id = u.id AND ur.role = 'OWNER')) AND EXISTS (SELECT 1 FROM core.user_roles r2"
                    + " WHERE r2.user_id = u.id AND r2.role IN ('OWNER','WAREHOUSE_STAFF','WAREHOUSE_MANAGER')))")
            .param("u", userId)
            .param("w", locked.warehouseId())
            .query(Boolean.class)
            .single();
    if (!eligible) {
      throw ApiException.validation(
          FieldError.atPointer(
              "/userId", "INVALID_VALUE", "Choose active warehouse staff of this warehouse."));
    }
    jdbc.sql(
            "UPDATE core.pick_tasks SET assignee_id = :u, updated_at = now(), updated_by = :actor,"
                + " version = version + 1 WHERE id = :id")
        .param("u", userId)
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "pick_task.assigned",
        "pick_task",
        id,
        locked.assignee() == null ? Map.of() : Map.of("assigneeId", locked.assignee().toString()),
        Map.of("assigneeId", userId.toString()),
        null,
        null);
    return view(id, caller);
  }

  @PreAuthorize("hasAuthority('" + Permissions.PICKING_PERFORM + "')")
  @Transactional
  public ObjectNode start(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    Locked locked = lock(id, caller);
    if (!locked.status().equals("PENDING")) {
      throw ApiException.withData(
          ErrorCode.PICK_TASK_INVALID_TRANSITION, Map.of("currentStatus", locked.status()));
    }
    if (locked.assignee() != null
        && !locked.assignee().equals(caller.id())
        && !caller.permissions().contains(Permissions.PICKING_ASSIGN)) {
      throw new ApiException(ErrorCode.PERMISSION_DENIED);
    }
    jdbc.sql(
            "UPDATE core.pick_tasks SET status = 'IN_PROGRESS', started_at = now(),"
                + " assignee_id = coalesce(assignee_id, :actor), updated_at = now(), updated_by = :actor,"
                + " version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    lifecycle.move(
        locked.orderId(), locked.orderStatus(), OrderStatus.Action.START_PICKING, caller, null);
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "pick_task.started",
        "pick_task",
        id,
        Map.of("status", "PENDING"),
        Map.of("status", "IN_PROGRESS"),
        null,
        null);
    return view(id, caller);
  }

  @PreAuthorize("hasAuthority('" + Permissions.PICKING_PERFORM + "')")
  @Transactional
  public ObjectNode pick(UUID id, UUID lineId, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Locked locked = lock(id, caller);
    unknown(body, Set.of("quantityPickedBase", "shortReason", "note"));
    List<FieldError> errors = new ArrayList<>();
    JsonNode qtyNode = body.get("quantityPickedBase");
    long qty = -1;
    if (qtyNode == null || !qtyNode.isIntegralNumber() || qtyNode.asLong() < 0) {
      errors.add(
          FieldError.atPointer(
              "/quantityPickedBase", "INVALID_VALUE", "Use a whole number, zero or more."));
    } else {
      qty = qtyNode.asLong();
    }
    String reason = null;
    JsonNode reasonNode = body.get("shortReason");
    if (reasonNode != null && !reasonNode.isNull()) {
      if (!reasonNode.isString() || !SHORT_REASONS.contains(reasonNode.asString())) {
        errors.add(
            FieldError.atPointer(
                "/shortReason", "INVALID_VALUE", "Use OUT_OF_STOCK, DAMAGED, NOT_FOUND or OTHER."));
      } else {
        reason = reasonNode.asString();
      }
    }
    String note = null;
    JsonNode noteNode = body.get("note");
    if (noteNode != null && !noteNode.isNull()) {
      if (!noteNode.isString() || noteNode.asString().length() > 500) {
        errors.add(FieldError.atPointer("/note", "LENGTH", "Use up to 500 characters."));
      } else {
        note = noteNode.asString();
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    if (!locked.status().equals("IN_PROGRESS")) {
      throw ApiException.withData(
          ErrorCode.PICK_TASK_INVALID_TRANSITION, Map.of("currentStatus", locked.status()));
    }
    if (!caller.id().equals(locked.assignee())
        && !caller.permissions().contains(Permissions.PICKING_ASSIGN)) {
      throw new ApiException(ErrorCode.PERMISSION_DENIED);
    }
    Long toPick =
        jdbc.sql(
                "SELECT qty_to_pick_base FROM core.pick_task_lines WHERE id = :l AND pick_task_id = :t")
            .param("l", lineId)
            .param("t", id)
            .query(Long.class)
            .optional()
            .orElseThrow(ApiException::notFound);
    if (qty > toPick) {
      throw ApiException.withData(
          ErrorCode.PICK_QUANTITY_EXCEEDS_REQUIRED, Map.of("maxBase", toPick));
    }
    if (qty < toPick && reason == null) {
      throw ApiException.validation(
          FieldError.atPointer("/shortReason", "REQUIRED", "Say why less was picked."));
    }
    jdbc.sql(
            "UPDATE core.pick_task_lines SET qty_picked_base = :q, short_reason = :r, updated_at = now(),"
                + " updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("q", qty)
        .param("r", qty < toPick ? reason : null)
        .param("actor", caller.id())
        .param("id", lineId)
        .update();
    if (note != null) {
      audit.record(
          AuditWriter.Actor.user(caller.id()),
          "pick_task.line_picked",
          "pick_task",
          id,
          null,
          Map.of("lineId", lineId.toString(), "quantityPickedBase", qty),
          note,
          null);
    }
    return lineView(lineId);
  }

  @PreAuthorize("hasAuthority('" + Permissions.PICKING_PERFORM + "')")
  @Transactional
  public ObjectNode complete(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    Locked locked = lock(id, caller);
    if (!locked.status().equals("IN_PROGRESS")) {
      throw ApiException.withData(
          ErrorCode.PICK_TASK_INVALID_TRANSITION, Map.of("currentStatus", locked.status()));
    }
    if (!caller.id().equals(locked.assignee())
        && !caller.permissions().contains(Permissions.PICKING_ASSIGN)) {
      throw new ApiException(ErrorCode.PERMISSION_DENIED);
    }
    record PickLine(
        UUID id,
        UUID orderLineId,
        UUID productId,
        long toPick,
        @Nullable Long picked,
        @Nullable String reason) {}
    List<PickLine> lines =
        jdbc.sql(
                "SELECT id, order_line_id, product_id, qty_to_pick_base, qty_picked_base, short_reason"
                    + " FROM core.pick_task_lines WHERE pick_task_id = :t ORDER BY id")
            .param("t", id)
            .query((rs, n) ->
                new PickLine(
                    UUID.fromString(rs.getString("id")),
                    UUID.fromString(rs.getString("order_line_id")),
                    UUID.fromString(rs.getString("product_id")),
                    rs.getLong("qty_to_pick_base"),
                    rs.getObject("qty_picked_base", Long.class),
                    rs.getString("short_reason")))
            .list();
    List<String> missing =
        lines.stream().filter(l -> l.picked() == null).map(l -> l.id().toString()).toList();
    if (!missing.isEmpty()) {
      throw ApiException.withData(ErrorCode.PICK_LINES_INCOMPLETE, Map.of("lineIds", missing));
    }
    long totalPicked = lines.stream().mapToLong(l -> l.picked() == null ? 0 : l.picked()).sum();
    if (totalPicked == 0) {
      throw new ApiException(ErrorCode.PICK_NOTHING_PICKED);
    }
    Map<UUID, Long> shortByProduct = new LinkedHashMap<>();
    ArrayNode shorts = json.createArrayNode();
    for (PickLine line : lines) {
      long picked = line.picked() == null ? 0 : line.picked();
      jdbc.sql(
              "UPDATE core.order_lines SET qty_picked_base = :q, updated_at = now(), updated_by = :actor,"
                  + " version = version + 1 WHERE id = :id")
          .param("q", picked)
          .param("actor", caller.id())
          .param("id", line.orderLineId())
          .update();
      long shortage = line.toPick() - picked;
      if (shortage > 0) {
        shortByProduct.merge(line.productId(), shortage, Long::sum);
        UUID discrepancy = Ids.newId();
        jdbc.sql(
                "INSERT INTO core.discrepancies (id, tenant_id, discrepancy_type, ref_type, ref_id, warehouse_id,"
                    + " product_id, qty_base, reason, created_by, updated_by) VALUES (:id, :t, 'SHORT_PICK',"
                    + " 'PICK_TASK', :ref, :w, :p, :qty, :reason, :actor, :actor)")
            .param("id", discrepancy)
            .param("t", TenantContext.requireTenantId())
            .param("ref", id)
            .param("w", locked.warehouseId())
            .param("p", line.productId())
            .param("qty", shortage)
            .param("reason", line.reason() == null ? "OTHER" : line.reason())
            .param("actor", caller.id())
            .update();
        ObjectNode item = shorts.addObject();
        item.put("discrepancyId", discrepancy.toString());
        item.put("productId", line.productId().toString());
        item.put("quantityBase", shortage);
      }
    }
    if (!shortByProduct.isEmpty()) {
      stock.release(
          locked.warehouseId(),
          shortByProduct.entrySet().stream()
              .map(e -> new StockService.Need(e.getKey(), e.getValue()))
              .toList(),
          new StockService.Ref("PICK_TASK", id),
          AuditWriter.Actor.user(caller.id()));
    }
    jdbc.sql(
            "UPDATE core.pick_tasks SET status = 'COMPLETED', completed_at = now(), updated_at = now(),"
                + " updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    lifecycle.move(locked.orderId(), locked.orderStatus(), OrderStatus.Action.PACK, caller, null);
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "pick_task.completed",
        "pick_task",
        id,
        Map.of("status", "IN_PROGRESS"),
        Map.of("status", "COMPLETED", "shortLines", shorts.size()),
        null,
        null);
    ObjectNode out = view(id, caller);
    out.set("shortPicks", shorts);
    return out;
  }

  // ------------------------------------------------------------------------------------------
  // Internals
  // ------------------------------------------------------------------------------------------

  private record Locked(
      UUID orderId,
      OrderStatus orderStatus,
      UUID warehouseId,
      String status,
      @Nullable UUID assignee) {}

  /** Locks the order, then the task. The task must be visible to the caller. */
  private Locked lock(UUID id, CurrentUser caller) {
    Where where = visible(caller).and("t.id = ?", id);
    UUID orderId =
        jdbc.sql(
                "SELECT t.order_id FROM core.pick_tasks t JOIN core.orders o ON o.id = t.order_id WHERE "
                    + where.sql())
            .params(where.params())
            .query(UUID.class)
            .optional()
            .orElseThrow(ApiException::notFound);
    OrderStatus orderStatus =
        jdbc.sql("SELECT status FROM core.orders WHERE id = :id FOR UPDATE")
            .param("id", orderId)
            .query((rs, n) -> OrderStatus.valueOf(rs.getString("status")))
            .single();
    return jdbc.sql(
            "SELECT warehouse_id, status, assignee_id FROM core.pick_tasks WHERE id = :id FOR UPDATE")
        .param("id", id)
        .query((rs, n) ->
            new Locked(
                orderId,
                orderStatus,
                UUID.fromString(rs.getString("warehouse_id")),
                rs.getString("status"),
                rs.getString("assignee_id") == null
                    ? null
                    : UUID.fromString(rs.getString("assignee_id"))))
        .single();
  }

  /** Warehouses assigned to the caller; warehouse staff also see only their own or unassigned. */
  private Where visible(CurrentUser caller) {
    Where where = new Where();
    WarehouseScope.limit(where, caller, "t.warehouse_id");
    if (!caller.roles().contains(Role.OWNER)
        && !caller.permissions().contains(Permissions.PICKING_ASSIGN)) {
      where.and("(t.assignee_id IS NULL OR t.assignee_id = ?)", caller.id());
    }
    return where;
  }

  private static final String SUMMARY_COLUMNS =
      "t.warehouse_id, t.order_id, t.assignee_id, t.status, t.started_at, t.completed_at, t.put_away_at,"
          + " t.version, o.order_no, o.route_id, r.name AS retailer_name, rt.name AS route_name,"
          + " (SELECT count(*) FROM core.pick_task_lines l WHERE l.pick_task_id = t.id) AS line_count,"
          + " (SELECT count(*) FROM core.pick_task_lines l WHERE l.pick_task_id = t.id AND l.qty_picked_base IS NOT NULL)"
          + " AS lines_recorded";

  private static final String SUMMARY_FROM =
      " FROM core.pick_tasks t JOIN core.orders o ON o.id = t.order_id"
          + " JOIN core.retailers r ON r.id = o.retailer_id JOIN core.routes rt ON rt.id = o.route_id";

  private ObjectNode summary(ResultSet rs) throws SQLException {
    ObjectNode node = json.createObjectNode();
    node.put("id", rs.getString("id"));
    node.put("orderId", rs.getString("order_id"));
    node.put("orderNo", rs.getString("order_no"));
    node.put("warehouseId", rs.getString("warehouse_id"));
    node.put("routeId", rs.getString("route_id"));
    node.put("routeName", rs.getString("route_name"));
    node.put("retailerName", rs.getString("retailer_name"));
    putNullable(node, "assigneeId", rs.getString("assignee_id"));
    node.put("status", rs.getString("status"));
    node.put("lineCount", rs.getInt("line_count"));
    node.put("linesRecorded", rs.getInt("lines_recorded"));
    putInstant(node, "startedAt", rs, "started_at");
    putInstant(node, "completedAt", rs, "completed_at");
    putInstant(node, "putAwayAt", rs, "put_away_at");
    node.put("version", rs.getLong("version"));
    return node;
  }

  private ObjectNode view(UUID id, CurrentUser caller) {
    Where where = visible(caller).and("t.id = ?", id);
    ObjectNode node =
        jdbc.sql("SELECT t.id, " + SUMMARY_COLUMNS + SUMMARY_FROM + " WHERE " + where.sql())
            .params(where.params())
            .query((rs, n) -> summary(rs))
            .optional()
            .orElseThrow(ApiException::notFound);
    ArrayNode lines = node.putArray("lines");
    jdbc.sql(LINE_SELECT + " WHERE l.pick_task_id = :t ORDER BY ol.line_no")
        .param("t", id)
        .query((rs, n) -> lines.add(line(rs)))
        .list();
    return node;
  }

  private static final String LINE_SELECT =
      "SELECT l.id, l.order_line_id, l.product_id, l.qty_to_pick_base, l.qty_picked_base, l.short_reason,"
          + " p.sku, p.name, p.base_unit, ol.is_free FROM core.pick_task_lines l"
          + " JOIN core.products p ON p.id = l.product_id JOIN core.order_lines ol ON ol.id = l.order_line_id";

  private ObjectNode lineView(UUID lineId) {
    return jdbc.sql(LINE_SELECT + " WHERE l.id = :id")
        .param("id", lineId)
        .query((rs, n) -> line(rs))
        .single();
  }

  private ObjectNode line(ResultSet rs) throws SQLException {
    ObjectNode node = json.createObjectNode();
    node.put("id", rs.getString("id"));
    node.put("orderLineId", rs.getString("order_line_id"));
    node.put("productId", rs.getString("product_id"));
    node.put("sku", rs.getString("sku"));
    node.put("productName", rs.getString("name"));
    node.put("baseUnit", rs.getString("base_unit"));
    node.put("isFree", rs.getBoolean("is_free"));
    node.put("quantityToPickBase", rs.getLong("qty_to_pick_base"));
    Long picked = rs.getObject("qty_picked_base", Long.class);
    if (picked == null) {
      node.putNull("quantityPickedBase");
    } else {
      node.put("quantityPickedBase", picked);
    }
    putNullable(node, "shortReason", rs.getString("short_reason"));
    return node;
  }

  private static void putNullable(ObjectNode node, String name, @Nullable String value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value);
    }
  }

  private static void putInstant(ObjectNode node, String name, ResultSet rs, String column)
      throws SQLException {
    OffsetDateTime at = rs.getObject(column, OffsetDateTime.class);
    if (at == null) {
      node.putNull(name);
    } else {
      node.put(name, at.toInstant().toString());
    }
  }

  private static void uuid(Map<String, String> params, String name, String column, Where where) {
    String raw = params.get(name);
    if (raw != null) {
      try {
        where.and(column + " = ?", UUID.fromString(raw));
      } catch (IllegalArgumentException e) {
        throw ApiException.validation(FieldError.atParameter(name, "INVALID_FORMAT", null));
      }
    }
  }

  private static UUID uuidField(JsonNode body, String name) {
    JsonNode node = body.get(name);
    try {
      if (node != null && node.isString()) {
        return UUID.fromString(node.asString());
      }
    } catch (IllegalArgumentException e) {
      // falls through to the error below
    }
    throw ApiException.validation(FieldError.atPointer("/" + name, "INVALID_FORMAT", "Use an id."));
  }

  private static void unknown(JsonNode body, Set<String> allowed) {
    if (!body.isObject()) {
      throw ApiException.validation(
          FieldError.atPointer("", "INVALID_TYPE", "Send a JSON object."));
    }
    List<FieldError> errors = new ArrayList<>();
    body.propertyNames().stream()
        .filter(name -> !allowed.contains(name))
        .forEach(name ->
            errors.add(
                FieldError.atPointer("/" + name, "UNKNOWN_FIELD", "This field does not exist.")));
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
  }
}
