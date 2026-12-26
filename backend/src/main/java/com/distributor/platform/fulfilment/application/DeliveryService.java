package com.distributor.platform.fulfilment.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.orders.application.OrderLifecycle;
import com.distributor.platform.orders.domain.OrderStatus;
import com.distributor.platform.receivables.application.Documents;
import com.distributor.platform.receivables.application.ReceivableLedger;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Deliveries (BE-6.02): the driver's confirm, fail and visit-return actions, and the read side the
 * delivery app caches. The order row is locked first, then the delivery, the same order every other
 * path uses.
 *
 * <p>Confirm posts the INVOICE for what was delivered. Free goods are recomputed on the server
 * (D25): floor(paid delivered / X) x Y, capped at what was picked; whatever was not delivered is
 * expected back at check-in (D24).
 */
@Service
public class DeliveryService {

  private static final Set<String> LIST_PARAMS =
      Set.of("tripId", "driverId", "status", "retailerId", "orderId", "limit", "cursor");
  private static final Set<String> STATUSES =
      Set.of("PENDING", "DELIVERED", "PARTIALLY_DELIVERED", "FAILED");
  private static final Set<String> FAILURE_REASONS =
      Set.of(
          "SHOP_CLOSED",
          "RETAILER_REFUSED",
          "NO_PAYMENT",
          "ADDRESS_NOT_FOUND",
          "VEHICLE_ISSUE",
          "OTHER");
  private static final int MAX_LINES = 500;

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;
  private final OrderLifecycle lifecycle;
  private final ReceivableLedger ledger;
  private final Documents documents;
  private final ReturnService returns;
  private final AuditWriter audit;

  public DeliveryService(
      JdbcClient jdbc,
      JsonMapper json,
      KeysetCursor cursors,
      OrderLifecycle lifecycle,
      ReceivableLedger ledger,
      Documents documents,
      ReturnService returns,
      AuditWriter audit) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
    this.lifecycle = lifecycle;
    this.ledger = ledger;
    this.documents = documents;
    this.returns = returns;
    this.audit = audit;
  }

  // ------------------------------------------------------------------------------------------
  // Reads
  // ------------------------------------------------------------------------------------------

  @PreAuthorize("hasAuthority('" + Permissions.TRIPS_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    CurrentUser caller = CurrentUsers.require();
    List<FieldError> unknown = new ArrayList<>();
    params.keySet().stream()
        .filter(name -> !LIST_PARAMS.contains(name))
        .forEach(name ->
            unknown.add(
                FieldError.atParameter(name, "UNKNOWN_FIELD", "This filter does not exist.")));
    Inputs.throwIf(unknown);
    int limit;
    try {
      limit =
          Limits.pageSize(
              params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
    Where where = visible(caller);
    String status = params.get("status");
    if (status != null) {
      List<String> wanted = List.of(status.split(",", -1));
      if (!STATUSES.containsAll(wanted)) {
        throw ApiException.validation(FieldError.atParameter("status", "INVALID_VALUE", null));
      }
      where.and("d.status = ANY(" + where.param(wanted.toArray(String[]::new)) + ")");
    }
    uuid(params, "tripId", "d.trip_id", where);
    uuid(params, "retailerId", "o.retailer_id", where);
    uuid(params, "orderId", "d.order_id", where);
    String driver = params.get("driverId");
    if (driver != null) {
      if (driver.equals("me")) {
        where.and("t.driver_id = ?", caller.id());
      } else {
        uuid(params, "driverId", "t.driver_id", where);
      }
    }
    String fingerprint =
        "deliveries|"
            + params.entrySet().stream()
                .filter(e -> !e.getKey().equals("cursor") && !e.getKey().equals("limit"))
                .sorted(Map.Entry.comparingByKey())
                .toList();
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position at = cursors.decode(cursor, fingerprint, 0);
      where.and("d.id < ?", at.id());
    }
    List<UUID> ids =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT d.id FROM core.deliveries d JOIN core.delivery_trips t ON t.id = d.trip_id"
                        + " JOIN core.orders o ON o.id = d.order_id WHERE "
                        + where.sql()
                        + " ORDER BY d.id DESC LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> UUID.fromString(rs.getString("id")))
                .list());
    String next = null;
    if (ids.size() > limit) {
      ids.subList(limit, ids.size()).clear();
      next = cursors.encode(List.of(), ids.get(ids.size() - 1), fingerprint);
    }
    return new Page<>(ids.stream().map(id -> view(id, false)).toList(), next);
  }

  @PreAuthorize("hasAuthority('" + Permissions.TRIPS_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode get(UUID id) {
    Where where = visible(CurrentUsers.require()).and("d.id = ?", id);
    boolean found =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.deliveries d JOIN core.delivery_trips t ON t.id = d.trip_id"
                    + " JOIN core.orders o ON o.id = d.order_id WHERE "
                    + where.sql()
                    + ")")
            .params(where.params())
            .query(Boolean.class)
            .single();
    if (!found) {
      throw ApiException.notFound();
    }
    return view(id, true);
  }

  // ------------------------------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------------------------------

  private record Target(
      UUID id,
      UUID tripId,
      UUID orderId,
      UUID retailerId,
      String status,
      String tripStatus,
      UUID warehouseId) {}

  private record Line(
      UUID dlId,
      UUID orderLineId,
      UUID productId,
      long dispatched,
      long ordered,
      boolean free,
      @Nullable UUID parent,
      @Nullable UUID ruleId,
      long lineTotal,
      int lineNo) {}

  private record Req(long delivered, long shortBase, long refused, @Nullable String reason) {}

  private record Result(
      long delivered, long undelivered, @Nullable String undeliveredReason, boolean corrected) {}

  @PreAuthorize("hasAuthority('" + Permissions.DELIVERIES_PERFORM + "')")
  @Transactional
  public ObjectNode confirm(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Target target = lock(id, caller);
    requirePending(target);
    List<FieldError> errors = new ArrayList<>();
    Inputs.object(body, "", Set.of("lines", "occurredAt", "receivedBy"), errors);
    Instant occurredAt =
        body.isObject() ? Inputs.instant(body, "occurredAt", "", true, errors) : null;
    String receivedBy =
        body.isObject() ? Inputs.text(body, "receivedBy", "", 120, false, errors) : null;
    Map<UUID, Req> requested = parseConfirmLines(body, errors);
    Inputs.throwIf(errors);

    List<Line> lines = loadLines(id);
    Map<UUID, long[]> rules = loadRules(lines);
    Map<UUID, Result> results = new LinkedHashMap<>();
    List<FieldError> mismatches = new ArrayList<>();
    for (UUID given : requested.keySet()) {
      if (lines.stream().noneMatch(l -> l.orderLineId().equals(given))) {
        errors.add(
            FieldError.atPointer(
                "/lines", "NOT_FOUND", "Line " + given + " is not on this delivery."));
      }
    }
    Inputs.throwIf(errors);
    for (Line line : lines) {
      if (line.free()) {
        continue;
      }
      Req req = requested.get(line.orderLineId());
      long delivered = req == null ? 0 : req.delivered();
      long shortBase = req == null ? 0 : req.shortBase();
      long refused = req == null ? 0 : req.refused();
      if (delivered + shortBase + refused != line.dispatched()) {
        mismatches.add(
            FieldError.atPointer(
                "/lines",
                "DELIVERY_QUANTITY_MISMATCH",
                "Line "
                    + line.orderLineId()
                    + ": delivered + short + refused must equal "
                    + line.dispatched()
                    + "."));
        continue;
      }
      results.put(
          line.orderLineId(),
          new Result(
              delivered, line.dispatched() - delivered, reason(req, shortBase, refused), false));
    }
    if (!mismatches.isEmpty()) {
      throw new ApiException(
          ErrorCode.DELIVERY_QUANTITY_MISMATCH, null, Map.of(), mismatches, null);
    }
    long anyDelivered = 0;
    for (Line line : lines) {
      if (!line.free()) {
        anyDelivered += Objects.requireNonNull(results.get(line.orderLineId())).delivered();
      }
    }
    for (Line line : lines) {
      if (!line.free()) {
        continue;
      }
      Req req = requested.get(line.orderLineId());
      long paid =
          line.parent() == null
              ? 0
              : results.get(line.parent()) == null
                  ? 0
                  : Objects.requireNonNull(results.get(line.parent())).delivered();
      long[] rule =
          line.ruleId() != null
              ? rules.get(line.ruleId())
              : line.parent() == null ? null : ruleOf(lines, line.parent(), rules);
      long delivered;
      if (rule != null && rule[0] > 0) {
        delivered = Math.min(line.dispatched(), Math.multiplyExact(paid / rule[0], rule[1]));
      } else {
        delivered = Math.min(line.dispatched(), req == null ? 0 : req.delivered());
      }
      boolean corrected = req != null && req.delivered() != delivered;
      String undeliveredReason =
          delivered < line.dispatched() ? reason(req, 0, req == null ? 0 : req.refused()) : null;
      results.put(
          line.orderLineId(),
          new Result(delivered, line.dispatched() - delivered, undeliveredReason, corrected));
      anyDelivered += delivered;
    }
    if (anyDelivered == 0) {
      throw ApiException.validation(
          FieldError.atPointer(
              "/lines",
              "NOTHING_DELIVERED",
              "Nothing was delivered; record a failed delivery instead."));
    }

    boolean complete = true;
    long invoiceTotal = 0;
    for (Line line : lines) {
      Result result = Objects.requireNonNull(results.get(line.orderLineId()));
      if (result.delivered() != line.ordered()) {
        complete = false;
      }
      if (!line.free() && result.delivered() > 0) {
        invoiceTotal += share(line.lineTotal(), result.delivered(), line.ordered());
      }
      jdbc.sql(
              "UPDATE core.delivery_lines SET qty_delivered_base = :d, qty_undelivered_base = :u, undelivered_reason = :r,"
                  + " updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
          .param("d", result.delivered())
          .param("u", result.undelivered())
          .param("r", result.undeliveredReason())
          .param("actor", caller.id())
          .param("id", line.dlId())
          .update();
      jdbc.sql(
              "UPDATE core.order_lines SET qty_delivered_base = :d, updated_at = now(), updated_by = :actor,"
                  + " version = version + 1 WHERE id = :id")
          .param("d", result.delivered())
          .param("actor", caller.id())
          .param("id", line.orderLineId())
          .update();
    }
    String status = complete ? "DELIVERED" : "PARTIALLY_DELIVERED";
    String invoiceNo = documents.invoiceNo();
    String currency =
        jdbc.sql("SELECT currency FROM core.deliveries WHERE id = :id")
            .param("id", id)
            .query((rs, n) -> rs.getString(1).trim())
            .single();
    if (invoiceTotal > 0) {
      ledger.post(
          new ReceivableLedger.Entry(
              target.retailerId(),
              "INVOICE",
              invoiceTotal,
              documents.localDate(Objects.requireNonNull(occurredAt)),
              invoiceNo,
              "DELIVERY",
              id,
              null,
              null),
          AuditWriter.Actor.user(caller.id()));
    }
    jdbc.sql(
            "UPDATE core.deliveries SET status = :status, invoice_no = :invoice, invoice_total_minor = :total,"
                + " occurred_at = :at, received_at = now(), recipient_name = :recipient, updated_at = now(),"
                + " updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("status", status)
        .param("invoice", invoiceNo)
        .param("total", invoiceTotal)
        .param("at", Timestamp.from(Objects.requireNonNull(occurredAt)))
        .param("recipient", receivedBy)
        .param("actor", caller.id())
        .param("id", id)
        .update();
    lifecycle.move(
        target.orderId(),
        OrderStatus.DISPATCHED,
        complete ? OrderStatus.Action.DELIVER : OrderStatus.Action.DELIVER_PARTIALLY,
        caller,
        null);
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "delivery.confirmed",
        "delivery",
        id,
        Map.of("status", "PENDING"),
        Map.of(
            "status",
            status,
            "invoiceNo",
            invoiceNo,
            "invoiceMinor",
            invoiceTotal,
            "currency",
            currency),
        null,
        null);
    return view(id, true);
  }

  @PreAuthorize("hasAuthority('" + Permissions.DELIVERIES_PERFORM + "')")
  @Transactional
  public ObjectNode fail(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Target target = lock(id, caller);
    requirePending(target);
    List<FieldError> errors = new ArrayList<>();
    Inputs.object(body, "", Set.of("reason", "occurredAt", "note"), errors);
    String reason =
        body.isObject() ? Inputs.choice(body, "reason", "", FAILURE_REASONS, true, errors) : null;
    Instant occurredAt =
        body.isObject() ? Inputs.instant(body, "occurredAt", "", true, errors) : null;
    String note = body.isObject() ? Inputs.text(body, "note", "", 500, false, errors) : null;
    Inputs.throwIf(errors);
    jdbc.sql(
            "UPDATE core.delivery_lines SET qty_delivered_base = 0, qty_undelivered_base = qty_dispatched_base,"
                + " undelivered_reason = CASE WHEN qty_dispatched_base > 0 THEN 'FAILED_STOP' END, updated_at = now(),"
                + " updated_by = :actor, version = version + 1 WHERE delivery_id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    jdbc.sql(
            "UPDATE core.deliveries SET status = 'FAILED', failure_reason = :reason, occurred_at = :at, received_at = now(),"
                + " updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("reason", reason)
        .param("at", Timestamp.from(Objects.requireNonNull(occurredAt)))
        .param("actor", caller.id())
        .param("id", id)
        .update();
    lifecycle.move(
        target.orderId(),
        OrderStatus.DISPATCHED,
        OrderStatus.Action.FAIL_DELIVERY,
        caller,
        note == null ? reason : reason + ": " + note);
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "delivery.failed",
        "delivery",
        id,
        Map.of("status", "PENDING"),
        Map.of("status", "FAILED", "reason", Objects.requireNonNull(reason)),
        note,
        null);
    return view(id, true);
  }

  /** Goods the retailer hands back at the door; a REQUESTED return that travels on the trip. */
  @PreAuthorize("hasAuthority('" + Permissions.DELIVERIES_PERFORM + "')")
  @Transactional
  public ObjectNode recordReturn(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Target target = lock(id, caller);
    if (!target.status().equals("DELIVERED") && !target.status().equals("PARTIALLY_DELIVERED")) {
      throw ApiException.withData(
          ErrorCode.RETURN_ORDER_NOT_DELIVERED, Map.of("currentStatus", target.status()));
    }
    if (!target.tripStatus().equals("DISPATCHED") && !target.tripStatus().equals("RETURNED")) {
      throw ApiException.withData(
          ErrorCode.DELIVERY_INVALID_TRANSITION, Map.of("currentStatus", target.status()));
    }
    return returns.createVisit(target.orderId(), target.tripId(), body, caller);
  }

  // ------------------------------------------------------------------------------------------
  // Internals
  // ------------------------------------------------------------------------------------------

  /** Finds the delivery, checks the caller may act on it, locks the order and then the delivery. */
  private Target lock(UUID id, CurrentUser caller) {
    Target found =
        jdbc.sql(
                "SELECT d.id, d.trip_id, d.order_id, o.retailer_id, d.status, t.status AS trip_status, t.driver_id,"
                    + " t.warehouse_id FROM core.deliveries d JOIN core.delivery_trips t ON t.id = d.trip_id"
                    + " JOIN core.orders o ON o.id = d.order_id WHERE d.id = :id")
            .param("id", id)
            .query((rs, n) -> {
              UUID driver = UUID.fromString(rs.getString("driver_id"));
              UUID warehouse = UUID.fromString(rs.getString("warehouse_id"));
              checkAccess(caller, driver, warehouse);
              return new Target(
                  id,
                  UUID.fromString(rs.getString("trip_id")),
                  UUID.fromString(rs.getString("order_id")),
                  UUID.fromString(rs.getString("retailer_id")),
                  rs.getString("status"),
                  rs.getString("trip_status"),
                  warehouse);
            })
            .optional()
            .orElseThrow(ApiException::notFound);
    lifecycle.lockAll(List.of(found.orderId()));
    String status =
        jdbc.sql("SELECT status FROM core.deliveries WHERE id = :id FOR UPDATE")
            .param("id", id)
            .query((rs, n) -> rs.getString(1))
            .single();
    return new Target(
        found.id(),
        found.tripId(),
        found.orderId(),
        found.retailerId(),
        status,
        found.tripStatus(),
        found.warehouseId());
  }

  /** Managers act within their warehouses, drivers on their own trips; anyone else is refused. */
  private void checkAccess(CurrentUser caller, UUID driver, UUID warehouse) {
    if (caller.permissions().contains(Permissions.TRIPS_MANAGE)) {
      if (caller.roles().contains(Role.OWNER)) {
        return;
      }
      boolean assigned =
          jdbc.sql(
                  "SELECT EXISTS (SELECT 1 FROM core.user_warehouses WHERE user_id = :u AND warehouse_id = :w)")
              .param("u", caller.id())
              .param("w", warehouse)
              .query(Boolean.class)
              .single();
      if (!assigned && !driver.equals(caller.id())) {
        throw ApiException.notFound();
      }
      return;
    }
    if (!driver.equals(caller.id())) {
      throw new ApiException(ErrorCode.DELIVERY_NOT_ASSIGNED);
    }
  }

  private static void requirePending(Target target) {
    if (!target.status().equals("PENDING")) {
      throw ApiException.withData(
          ErrorCode.DELIVERY_INVALID_TRANSITION, Map.of("currentStatus", target.status()));
    }
  }

  private List<Line> loadLines(UUID deliveryId) {
    return jdbc.sql(
            "SELECT dl.id, dl.order_line_id, dl.product_id, dl.qty_dispatched_base, ol.qty_ordered_base, ol.is_free,"
                + " ol.parent_line_id, ol.discount_rule_id, ol.line_total_minor, ol.line_no FROM core.delivery_lines dl"
                + " JOIN core.order_lines ol ON ol.id = dl.order_line_id WHERE dl.delivery_id = :d ORDER BY ol.line_no")
        .param("d", deliveryId)
        .query((rs, n) ->
            new Line(
                UUID.fromString(rs.getString("id")),
                UUID.fromString(rs.getString("order_line_id")),
                UUID.fromString(rs.getString("product_id")),
                rs.getLong("qty_dispatched_base"),
                rs.getLong("qty_ordered_base"),
                rs.getBoolean("is_free"),
                rs.getString("parent_line_id") == null
                    ? null
                    : UUID.fromString(rs.getString("parent_line_id")),
                rs.getString("discount_rule_id") == null
                    ? null
                    : UUID.fromString(rs.getString("discount_rule_id")),
                rs.getLong("line_total_minor"),
                rs.getInt("line_no")))
        .list();
  }

  /** X (buy) and Y (free) of the discount rules the lines refer to, in base units. */
  private Map<UUID, long[]> loadRules(List<Line> lines) {
    UUID[] ids =
        lines.stream().map(Line::ruleId).filter(Objects::nonNull).distinct().toArray(UUID[]::new);
    Map<UUID, long[]> out = new LinkedHashMap<>();
    if (ids.length == 0) {
      return out;
    }
    jdbc.sql(
            "SELECT id, buy_qty_base, free_qty_base FROM core.discount_rules WHERE id = ANY(:ids)"
                + " AND rule_type = 'BUY_X_GET_Y'")
        .param("ids", ids)
        .query((rs, n) -> {
          out.put(
              UUID.fromString(rs.getString("id")),
              new long[] {rs.getLong("buy_qty_base"), rs.getLong("free_qty_base")});
          return null;
        })
        .list();
    return out;
  }

  private static long @Nullable [] ruleOf(List<Line> lines, UUID lineId, Map<UUID, long[]> rules) {
    return lines.stream()
        .filter(l -> l.orderLineId().equals(lineId) && l.ruleId() != null)
        .map(l -> rules.get(l.ruleId()))
        .filter(Objects::nonNull)
        .findFirst()
        .orElse(null);
  }

  private static @Nullable String reason(@Nullable Req req, long shortBase, long refused) {
    if (req != null
        && req.reason() != null
        && req.reason().toUpperCase(Locale.ROOT).contains("DAMAG")
        && shortBase + refused > 0) {
      return "DAMAGED";
    }
    if (refused > 0) {
      return "REFUSED";
    }
    return "SHORT";
  }

  /** The share of a line's total for the delivered part of the ordered quantity, half-up. */
  static long share(long lineTotalMinor, long delivered, long ordered) {
    if (lineTotalMinor == 0 || ordered == 0) {
      return 0;
    }
    return BigDecimal.valueOf(lineTotalMinor)
        .multiply(BigDecimal.valueOf(delivered))
        .divide(BigDecimal.valueOf(ordered), 0, RoundingMode.HALF_UP)
        .longValueExact();
  }

  private static Map<UUID, Req> parseConfirmLines(JsonNode body, List<FieldError> errors) {
    Map<UUID, Req> out = new LinkedHashMap<>();
    JsonNode array = body.isObject() ? Inputs.array(body, "lines", "", 1, MAX_LINES, errors) : null;
    if (array == null) {
      return out;
    }
    for (int i = 0; i < array.size(); i++) {
      JsonNode line = array.get(i);
      String pointer = "/lines/" + i;
      Inputs.object(
          line,
          pointer,
          Set.of("orderLineId", "deliveredBase", "shortBase", "refusedBase", "reason"),
          errors);
      if (!line.isObject()) {
        continue;
      }
      UUID orderLine = Inputs.uuid(line, "orderLineId", pointer, errors);
      long delivered = Inputs.quantity(line, "deliveredBase", pointer, true, errors);
      long shortBase = Inputs.quantity(line, "shortBase", pointer, false, errors);
      long refused = Inputs.quantity(line, "refusedBase", pointer, false, errors);
      String reason = Inputs.text(line, "reason", pointer, 100, false, errors);
      if (orderLine != null) {
        if (out.put(orderLine, new Req(delivered, shortBase, refused, reason)) != null) {
          errors.add(
              FieldError.atPointer(
                  pointer + "/orderLineId", "DUPLICATE", "This line is listed twice."));
        }
      }
    }
    return out;
  }

  /** Managers see the warehouses assigned to them, drivers their own trips. */
  private Where visible(CurrentUser caller) {
    Where where = new Where();
    if (caller.permissions().contains(Permissions.TRIPS_MANAGE)) {
      WarehouseScope.limit(where, caller, "t.warehouse_id");
    } else if (!caller.roles().contains(Role.OWNER)) {
      where.and("t.driver_id = ?", caller.id());
    }
    return where.and("true");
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

  // ------------------------------------------------------------------------------------------
  // View
  // ------------------------------------------------------------------------------------------

  /** The delivery as the app needs it; withLines adds the line quantities. */
  ObjectNode view(UUID id, boolean withLines) {
    ObjectNode node = json.createObjectNode();
    if (jdbc.sql(
            "SELECT d.id, d.trip_id, t.trip_no, t.status AS trip_status, t.driver_id, d.order_id, o.order_no,"
                + " o.status AS order_status, d.attempt_no, d.stop_sequence, d.status, d.failure_reason, d.invoice_no,"
                + " d.invoice_total_minor, d.currency, d.occurred_at, d.received_at, d.recipient_name, d.version,"
                + " rt.id AS retailer_id, rt.name AS retailer_name, rt.phone_e164, rt.address_line1, rt.address_line2,"
                + " rt.city, rt.region_name, rt.postal_code, (SELECT e.id FROM core.receivable_entries e"
                + " WHERE e.ref_type = 'DELIVERY' AND e.ref_id = d.id AND e.entry_type = 'INVOICE' LIMIT 1) AS entry_id"
                + " FROM core.deliveries d JOIN core.delivery_trips t ON t.id = d.trip_id"
                + " JOIN core.orders o ON o.id = d.order_id JOIN core.retailers rt ON rt.id = o.retailer_id"
                + " WHERE d.id = :id")
        .param("id", id)
        .query((rs, n) -> {
          node.put("id", rs.getString("id"));
          node.put("tripId", rs.getString("trip_id"));
          node.put("tripNo", rs.getString("trip_no"));
          node.put("tripStatus", rs.getString("trip_status"));
          node.put("driverId", rs.getString("driver_id"));
          node.put("orderId", rs.getString("order_id"));
          node.put("orderNo", rs.getString("order_no"));
          node.put("orderStatus", rs.getString("order_status"));
          node.put("attemptNo", rs.getInt("attempt_no"));
          node.put("stopSequence", rs.getInt("stop_sequence"));
          node.put("status", rs.getString("status"));
          text(node, "failureReason", rs.getString("failure_reason"));
          String currency = rs.getString("currency").trim();
          node.put("currency", currency);
          if (rs.getString("invoice_no") == null) {
            node.putNull("invoice");
          } else {
            ObjectNode invoice = node.putObject("invoice");
            invoice.put("invoiceNo", rs.getString("invoice_no"));
            text(invoice, "entryId", rs.getString("entry_id"));
            ObjectNode amount = invoice.putObject("amount");
            amount.put("amountMinor", rs.getLong("invoice_total_minor"));
            amount.put("currency", currency);
          }
          instant(node, "occurredAt", rs, "occurred_at");
          instant(node, "receivedAt", rs, "received_at");
          text(node, "recipientName", rs.getString("recipient_name"));
          ObjectNode retailer = node.putObject("retailer");
          retailer.put("id", rs.getString("retailer_id"));
          retailer.put("name", rs.getString("retailer_name"));
          text(retailer, "phone", rs.getString("phone_e164"));
          text(retailer, "addressLine1", rs.getString("address_line1"));
          text(retailer, "addressLine2", rs.getString("address_line2"));
          text(retailer, "city", rs.getString("city"));
          text(retailer, "region", rs.getString("region_name"));
          text(retailer, "postalCode", rs.getString("postal_code"));
          node.put("version", rs.getLong("version"));
          return null;
        })
        .list()
        .isEmpty()) {
      throw ApiException.notFound();
    }
    if (withLines) {
      ArrayNode lines = node.putArray("lines");
      jdbc.sql(
              "SELECT dl.order_line_id, dl.product_id, p.sku, p.name, p.base_unit, ol.is_free, ol.parent_line_id,"
                  + " ol.qty_ordered_base, ol.line_total_minor, dl.qty_dispatched_base, dl.qty_delivered_base,"
                  + " dl.qty_undelivered_base, dl.undelivered_reason, dl.qty_returned_base FROM core.delivery_lines dl"
                  + " JOIN core.order_lines ol ON ol.id = dl.order_line_id JOIN core.products p ON p.id = dl.product_id"
                  + " WHERE dl.delivery_id = :id ORDER BY ol.line_no")
          .param("id", id)
          .query((rs, n) -> {
            ObjectNode line = lines.addObject();
            line.put("orderLineId", rs.getString("order_line_id"));
            line.put("productId", rs.getString("product_id"));
            line.put("sku", rs.getString("sku"));
            line.put("productName", rs.getString("name"));
            line.put("baseUnit", rs.getString("base_unit"));
            line.put("isFree", rs.getBoolean("is_free"));
            text(line, "parentLineId", rs.getString("parent_line_id"));
            line.put("orderedBase", rs.getLong("qty_ordered_base"));
            line.put("lineTotalMinor", rs.getLong("line_total_minor"));
            line.put("dispatchedBase", rs.getLong("qty_dispatched_base"));
            number(line, "deliveredBase", rs, "qty_delivered_base");
            number(line, "undeliveredBase", rs, "qty_undelivered_base");
            text(line, "undeliveredReason", rs.getString("undelivered_reason"));
            number(line, "returnedBase", rs, "qty_returned_base");
            return null;
          })
          .list();
    }
    return node;
  }

  private static void text(ObjectNode node, String name, @Nullable String value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value);
    }
  }

  private static void instant(ObjectNode node, String name, ResultSet rs, String column)
      throws SQLException {
    OffsetDateTime at = rs.getObject(column, OffsetDateTime.class);
    if (at == null) {
      node.putNull(name);
    } else {
      node.put(name, at.toInstant().toString());
    }
  }

  private static void number(ObjectNode node, String name, ResultSet rs, String column)
      throws SQLException {
    long value = rs.getLong(column);
    if (rs.wasNull()) {
      node.putNull(name);
    } else {
      node.put(name, value);
    }
  }
}
