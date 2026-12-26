package com.distributor.platform.fulfilment.application;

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
import com.distributor.platform.common.security.DataScopes;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.receivables.application.Documents;
import com.distributor.platform.receivables.application.ReceivableLedger;
import com.distributor.platform.stock.application.StockService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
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
 * Customer returns after delivery (BE-6.04; D26 to D29). A return is requested, approved (or
 * rejected) and then received: receiving puts every line back on the shelf (CUSTOMER_RETURN),
 * writes damaged lines off (ADJUSTMENT_OUT, approved by the return's approver) and posts the
 * CREDIT_NOTE at each line's net unit price, in one transaction. Returns recorded by a driver at
 * the retailer's door (source VISIT) are decided and received in one step at trip check-in.
 */
@Service
public class ReturnService {

  private static final Set<String> LIST_PARAMS =
      Set.of("status", "retailerId", "orderId", "tripId", "source", "limit", "cursor");
  private static final Set<String> STATUSES =
      Set.of("REQUESTED", "APPROVED", "REJECTED", "RECEIVED");
  private static final Set<String> SOURCES = Set.of("PORTAL", "VISIT", "COUNTER");
  private static final Set<String> CONDITIONS = Set.of("GOOD", "DAMAGED");
  private static final int MAX_LINES = 200;

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;
  private final StockService stock;
  private final ReceivableLedger ledger;
  private final Documents documents;
  private final AuditWriter audit;
  private final Outbox outbox;
  private final Clock clock;

  public ReturnService(
      JdbcClient jdbc,
      JsonMapper json,
      KeysetCursor cursors,
      StockService stock,
      ReceivableLedger ledger,
      Documents documents,
      AuditWriter audit,
      Outbox outbox,
      Clock clock) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
    this.stock = stock;
    this.ledger = ledger;
    this.documents = documents;
    this.audit = audit;
    this.outbox = outbox;
    this.clock = clock;
  }

  // ------------------------------------------------------------------------------------------
  // Reads
  // ------------------------------------------------------------------------------------------

  @PreAuthorize(
      "hasAnyAuthority('"
          + Permissions.ORDERS_READ
          + "','"
          + Permissions.PORTAL_RETURNS_REQUEST
          + "')")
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
    Where where = scope(caller);
    String status = params.get("status");
    if (status != null) {
      List<String> wanted = List.of(status.split(",", -1));
      if (!STATUSES.containsAll(wanted)) {
        throw ApiException.validation(FieldError.atParameter("status", "INVALID_VALUE", null));
      }
      where.and("r.status = ANY(" + where.param(wanted.toArray(String[]::new)) + ")");
    }
    String source = params.get("source");
    if (source != null) {
      if (!SOURCES.contains(source)) {
        throw ApiException.validation(FieldError.atParameter("source", "INVALID_VALUE", null));
      }
      where.and("r.source = ?", source);
    }
    uuid(params, "retailerId", "r.retailer_id", where);
    uuid(params, "orderId", "r.order_id", where);
    uuid(params, "tripId", "r.trip_id", where);
    String fingerprint =
        "returns|"
            + params.entrySet().stream()
                .filter(e -> !e.getKey().equals("cursor") && !e.getKey().equals("limit"))
                .sorted(Map.Entry.comparingByKey())
                .toList();
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position at = cursors.decode(cursor, fingerprint, 0);
      where.and("r.id < ?", at.id());
    }
    List<UUID> ids =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT r.id FROM core.returns r JOIN core.orders o ON o.id = r.order_id WHERE "
                        + where.sql()
                        + " ORDER BY r.id DESC LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> UUID.fromString(rs.getString("id")))
                .list());
    String next = null;
    if (ids.size() > limit) {
      ids.subList(limit, ids.size()).clear();
      next = cursors.encode(List.of(), ids.get(ids.size() - 1), fingerprint);
    }
    return new Page<>(ids.stream().map(this::view).toList(), next);
  }

  @PreAuthorize(
      "hasAnyAuthority('"
          + Permissions.ORDERS_READ
          + "','"
          + Permissions.PORTAL_RETURNS_REQUEST
          + "')")
  @Transactional(readOnly = true)
  public ObjectNode get(UUID id) {
    Where where = scope(CurrentUsers.require()).and("r.id = ?", id);
    boolean found =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.returns r JOIN core.orders o ON o.id = r.order_id WHERE "
                    + where.sql()
                    + ")")
            .params(where.params())
            .query(Boolean.class)
            .single();
    if (!found) {
      throw ApiException.notFound();
    }
    return view(id);
  }

  // ------------------------------------------------------------------------------------------
  // Request
  // ------------------------------------------------------------------------------------------

  /**
   * A return the retailer asks for in the portal: {orderId, lines, reason}. The order must be the
   * retailer's own (else 404) and delivered within the tenant's return window (D50).
   */
  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_RETURNS_REQUEST + "')")
  @Transactional
  public ObjectNode createPortal(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    UUID retailerId = caller.retailerId();
    if (retailerId == null) {
      throw ApiException.notFound();
    }
    List<FieldError> errors = new ArrayList<>();
    Inputs.object(body, "", Set.of("orderId", "lines", "reason"), errors);
    UUID orderId = body.isObject() ? Inputs.uuid(body, "orderId", "", errors) : null;
    Inputs.throwIf(errors);
    record Delivered(String status, java.time.@Nullable Instant deliveredAt, int windowDays) {}
    Delivered order =
        jdbc.sql(
                "SELECT o.status, (SELECT max(d.occurred_at) FROM core.deliveries d WHERE d.order_id = o.id"
                    + " AND d.status IN ('DELIVERED','PARTIALLY_DELIVERED')) AS delivered_at,"
                    + " (SELECT return_window_days FROM core.tenant_settings) AS window_days FROM core.orders o"
                    + " WHERE o.id = :id AND o.retailer_id = :retailer")
            .param("id", Objects.requireNonNull(orderId))
            .param("retailer", retailerId)
            .query((rs, n) -> {
              java.time.OffsetDateTime at =
                  rs.getObject("delivered_at", java.time.OffsetDateTime.class);
              return new Delivered(
                  rs.getString("status"),
                  at == null ? null : at.toInstant(),
                  rs.getInt("window_days"));
            })
            .optional()
            .orElseThrow(ApiException::notFound);
    if (!order.status().equals("DELIVERED") && !order.status().equals("PARTIALLY_DELIVERED")) {
      throw ApiException.withData(
          ErrorCode.RETURN_ORDER_NOT_DELIVERED, Map.of("currentStatus", order.status()));
    }
    java.time.Instant deliveredAt = order.deliveredAt();
    if (deliveredAt != null
        && documents
            .localDate(clock.instant())
            .isAfter(documents.localDate(deliveredAt).plusDays(order.windowDays()))) {
      throw ApiException.withData(
          ErrorCode.RETURN_WINDOW_EXPIRED, Map.of("returnWindowDays", order.windowDays()));
    }
    return view(createFor(orderId, "PORTAL", null, body, caller));
  }

  /** A return recorded at the counter or by a sales rep: {orderId, lines, reason}. */
  @PreAuthorize("hasAuthority('" + Permissions.RETURNS_REQUEST + "')")
  @Transactional
  public ObjectNode create(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    List<FieldError> errors = new ArrayList<>();
    Inputs.object(body, "", Set.of("orderId", "lines", "reason"), errors);
    UUID orderId = body.isObject() ? Inputs.uuid(body, "orderId", "", errors) : null;
    Inputs.throwIf(errors);
    Where where = new Where().and("o.id = ?", Objects.requireNonNull(orderId));
    Where routes = DataScopes.ownRoutes(caller, "o.route_id");
    if (routes != null) {
      where.merge(routes);
    }
    boolean visible =
        jdbc.sql("SELECT EXISTS (SELECT 1 FROM core.orders o WHERE " + where.sql() + ")")
            .params(where.params())
            .query(Boolean.class)
            .single();
    if (!visible) {
      throw ApiException.validation(
          FieldError.atPointer("/orderId", "NOT_FOUND", "This order does not exist."));
    }
    return view(createFor(orderId, "COUNTER", null, body, caller));
  }

  /** A return the driver recorded at the door; the delivery service has checked the stop. */
  @Transactional(propagation = Propagation.MANDATORY)
  ObjectNode createVisit(UUID orderId, UUID tripId, JsonNode body, CurrentUser caller) {
    return view(createFor(orderId, "VISIT", tripId, body, caller));
  }

  private record ReqLine(
      UUID orderLineId, long quantity, String condition, @Nullable String reason, int index) {}

  private UUID createFor(
      UUID orderId, String source, @Nullable UUID tripId, JsonNode body, CurrentUser caller) {
    List<FieldError> errors = new ArrayList<>();
    if (source.equals("VISIT")) {
      Inputs.object(body, "", Set.of("lines", "occurredAt", "reason"), errors);
      Inputs.instant(body, "occurredAt", "", true, errors);
    }
    String reason = Inputs.text(body, "reason", "", 500, false, errors);
    List<ReqLine> lines = parseLines(body, errors);
    Inputs.throwIf(errors);

    record OrderHead(String status, UUID retailerId, UUID warehouseId, String currency) {}
    OrderHead order =
        jdbc.sql(
                "SELECT status, retailer_id, warehouse_id, currency FROM core.orders WHERE id = :id FOR UPDATE")
            .param("id", orderId)
            .query((rs, n) ->
                new OrderHead(
                    rs.getString("status"),
                    UUID.fromString(rs.getString("retailer_id")),
                    UUID.fromString(rs.getString("warehouse_id")),
                    rs.getString("currency")))
            .optional()
            .orElseThrow(ApiException::notFound);
    if (!order.status().equals("DELIVERED") && !order.status().equals("PARTIALLY_DELIVERED")) {
      throw ApiException.withData(
          ErrorCode.RETURN_ORDER_NOT_DELIVERED, Map.of("currentStatus", order.status()));
    }

    record OrderLine(
        UUID id, UUID productId, long delivered, long ordered, long lineTotal, boolean free) {}
    Map<UUID, OrderLine> orderLines = new LinkedHashMap<>();
    jdbc.sql(
            "SELECT id, product_id, coalesce(qty_delivered_base, 0) AS delivered, qty_ordered_base,"
                + " line_total_minor, is_free FROM core.order_lines WHERE order_id = :o")
        .param("o", orderId)
        .query((rs, n) -> {
          UUID id = UUID.fromString(rs.getString("id"));
          orderLines.put(
              id,
              new OrderLine(
                  id,
                  UUID.fromString(rs.getString("product_id")),
                  rs.getLong("delivered"),
                  rs.getLong("qty_ordered_base"),
                  rs.getLong("line_total_minor"),
                  rs.getBoolean("is_free")));
          return null;
        })
        .list();
    Map<UUID, Long> already = new LinkedHashMap<>();
    jdbc.sql(
            "SELECT rl.order_line_id, sum(rl.qty_base) AS qty FROM core.return_lines rl"
                + " JOIN core.returns r ON r.id = rl.return_id WHERE rl.order_id = :o AND r.status <> 'REJECTED'"
                + " GROUP BY rl.order_line_id")
        .param("o", orderId)
        .query((rs, n) -> {
          already.put(UUID.fromString(rs.getString("order_line_id")), rs.getLong("qty"));
          return null;
        })
        .list();

    Map<UUID, Long> requested = new LinkedHashMap<>();
    Set<String> seen = new LinkedHashSet<>();
    for (ReqLine line : lines) {
      if (!orderLines.containsKey(line.orderLineId())) {
        errors.add(
            FieldError.atPointer(
                "/lines/" + line.index() + "/orderLineId",
                "NOT_FOUND",
                "This line is not on the order."));
        continue;
      }
      if (!seen.add(line.orderLineId() + "|" + line.condition())) {
        errors.add(
            FieldError.atPointer(
                "/lines/" + line.index(),
                "DUPLICATE",
                "Send one line per order line and condition."));
      }
      requested.merge(line.orderLineId(), line.quantity(), Long::sum);
    }
    Inputs.throwIf(errors);
    for (Map.Entry<UUID, Long> entry : requested.entrySet()) {
      OrderLine ol = Objects.requireNonNull(orderLines.get(entry.getKey()));
      long open = ol.delivered() - already.getOrDefault(entry.getKey(), 0L);
      if (entry.getValue() > open) {
        errors.add(
            FieldError.atPointer(
                "/lines",
                "RETURN_QUANTITY_EXCEEDS_DELIVERED",
                "Line "
                    + entry.getKey()
                    + ": at most "
                    + Math.max(open, 0)
                    + " can still be returned."));
      }
    }
    if (!errors.isEmpty()) {
      throw new ApiException(
          ErrorCode.RETURN_QUANTITY_EXCEEDS_DELIVERED, null, Map.of(), errors, null);
    }

    UUID id = Ids.newId();
    String returnNo = documents.returnNo();
    String orderNo =
        jdbc.sql("SELECT coalesce(order_no, '') FROM core.orders WHERE id = :id")
            .param("id", orderId)
            .query(String.class)
            .single();
    String headerReason = reason;
    if (headerReason == null) {
      String joined =
          lines.stream()
              .map(ReqLine::reason)
              .filter(Objects::nonNull)
              .distinct()
              .reduce((a, b) -> a + "; " + b)
              .orElse("Customer return");
      headerReason = joined.length() > 500 ? joined.substring(0, 500) : joined;
    }
    jdbc.sql(
            "INSERT INTO core.returns (id, tenant_id, return_no, retailer_id, order_id, warehouse_id, source, trip_id,"
                + " reason, requested_by, currency, created_by, updated_by) VALUES (:id, :t, :no, :retailer, :order,"
                + " :w, :source, :trip, :reason, :actor, :currency, :actor, :actor)")
        .param("id", id)
        .param("t", TenantContext.requireTenantId())
        .param("no", returnNo)
        .param("retailer", order.retailerId())
        .param("order", orderId)
        .param("w", order.warehouseId())
        .param("source", source)
        .param("trip", tripId)
        .param("reason", headerReason)
        .param("actor", caller.id())
        .param("currency", order.currency())
        .update();
    long total = 0;
    for (ReqLine line : lines) {
      OrderLine ol = Objects.requireNonNull(orderLines.get(line.orderLineId()));
      long unit = unitCredit(ol.lineTotal(), ol.ordered());
      total += unit * line.quantity();
      jdbc.sql(
              "INSERT INTO core.return_lines (id, tenant_id, order_id, return_id, order_line_id, product_id, qty_base,"
                  + " condition, unit_credit_minor, line_credit_minor, created_by, updated_by) VALUES (:id, :t, :order,"
                  + " :ret, :line, :product, :qty, :condition, :unit, :total, :actor, :actor)")
          .param("id", Ids.newId())
          .param("t", TenantContext.requireTenantId())
          .param("order", orderId)
          .param("ret", id)
          .param("line", ol.id())
          .param("product", ol.productId())
          .param("qty", line.quantity())
          .param("condition", line.condition())
          .param("unit", unit)
          .param("total", unit * line.quantity())
          .param("actor", caller.id())
          .update();
    }
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "return.requested",
        "return",
        id,
        null,
        Map.of("source", source, "orderId", orderId.toString(), "creditMinor", total),
        headerReason,
        null);
    outbox.publish(
        "return",
        id,
        "return.requested.v1",
        Map.of(
            "actorId", caller.id().toString(),
            "returnNo", returnNo,
            "orderNo", orderNo));
    return id;
  }

  private static List<ReqLine> parseLines(JsonNode body, List<FieldError> errors) {
    List<ReqLine> out = new ArrayList<>();
    JsonNode array = body.isObject() ? Inputs.array(body, "lines", "", 1, MAX_LINES, errors) : null;
    if (array == null) {
      return out;
    }
    for (int i = 0; i < array.size(); i++) {
      JsonNode line = array.get(i);
      String pointer = "/lines/" + i;
      Inputs.object(
          line, pointer, Set.of("orderLineId", "quantityBase", "condition", "reason"), errors);
      if (!line.isObject()) {
        continue;
      }
      UUID orderLine = Inputs.uuid(line, "orderLineId", pointer, errors);
      long quantity = Inputs.quantity(line, "quantityBase", pointer, true, errors);
      if (line.hasNonNull("quantityBase") && quantity == 0 && errors.isEmpty()) {
        errors.add(
            FieldError.atPointer(
                pointer + "/quantityBase", "INVALID_VALUE", "Use more than zero."));
      }
      String condition = Inputs.choice(line, "condition", pointer, CONDITIONS, true, errors);
      String reason = Inputs.text(line, "reason", pointer, 200, false, errors);
      if (orderLine != null && condition != null) {
        out.add(new ReqLine(orderLine, quantity, condition, reason, i));
      }
    }
    return out;
  }

  /** The credit per base unit of a line: its total over the ordered quantity, rounded half-up. */
  static long unitCredit(long lineTotalMinor, long orderedBase) {
    if (lineTotalMinor == 0 || orderedBase == 0) {
      return 0;
    }
    return BigDecimal.valueOf(lineTotalMinor)
        .divide(BigDecimal.valueOf(orderedBase), 0, RoundingMode.HALF_UP)
        .longValueExact();
  }

  // ------------------------------------------------------------------------------------------
  // Decide and receive
  // ------------------------------------------------------------------------------------------

  private record Row(
      UUID id,
      String status,
      UUID retailerId,
      UUID orderId,
      UUID warehouseId,
      UUID requestedBy,
      @Nullable UUID decidedBy,
      @Nullable UUID tripId,
      String currency,
      String source) {}

  @PreAuthorize("hasAuthority('" + Permissions.RETURNS_APPROVE + "')")
  @Transactional
  public ObjectNode approve(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Row row = lock(id, caller);
    List<FieldError> errors = new ArrayList<>();
    Inputs.object(body, "", Set.of("note"), errors);
    Inputs.text(body, "note", "", 500, false, errors);
    Inputs.throwIf(errors);
    approveLocked(row, caller);
    return view(id);
  }

  @PreAuthorize("hasAuthority('" + Permissions.RETURNS_APPROVE + "')")
  @Transactional
  public ObjectNode reject(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Row row = lock(id, caller);
    List<FieldError> errors = new ArrayList<>();
    Inputs.object(body, "", Set.of("reason"), errors);
    String reason = Inputs.text(body, "reason", "", 500, true, errors);
    Inputs.throwIf(errors);
    rejectLocked(row, caller, Objects.requireNonNull(reason));
    return view(id);
  }

  @PreAuthorize("hasAuthority('" + Permissions.RETURNS_RECEIVE + "')")
  @Transactional
  public ObjectNode receive(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Row row = lock(id, caller);
    List<FieldError> errors = new ArrayList<>();
    Inputs.object(body, "", Set.of("warehouseId"), errors);
    UUID warehouse = body.isObject() ? Inputs.uuid(body, "warehouseId", "", errors) : null;
    Inputs.throwIf(errors);
    UUID warehouseId = Objects.requireNonNull(warehouse);
    boolean known =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.warehouses WHERE id = :id AND status = 'ACTIVE')")
            .param("id", warehouseId)
            .query(Boolean.class)
            .single();
    if (!known) {
      throw ApiException.validation(
          FieldError.atPointer("/warehouseId", "NOT_FOUND", "Choose an active warehouse."));
    }
    if (!caller.roles().contains(Role.OWNER)) {
      boolean assigned =
          jdbc.sql(
                  "SELECT EXISTS (SELECT 1 FROM core.user_warehouses WHERE user_id = :u AND warehouse_id = :w)")
              .param("u", caller.id())
              .param("w", warehouseId)
              .query(Boolean.class)
              .single();
      if (!assigned) {
        throw new ApiException(ErrorCode.PERMISSION_DENIED);
      }
    }
    receiveLocked(row, warehouseId, caller);
    return view(id);
  }

  /** Used by trip check-in: decide a visit return that is still REQUESTED. */
  @Transactional(propagation = Propagation.MANDATORY)
  void checkInDecision(
      UUID id,
      UUID tripId,
      UUID tripWarehouse,
      boolean approve,
      Map<UUID, String> conditions,
      CurrentUser caller) {
    Row row = lock(id, null);
    if (!tripId.equals(row.tripId()) || !row.status().equals("REQUESTED")) {
      throw ApiException.withData(
          ErrorCode.RETURN_INVALID_TRANSITION, Map.of("currentStatus", row.status()));
    }
    conditions.forEach((line, condition) -> setCondition(id, line, condition, caller));
    if (approve) {
      approveLocked(row, caller);
      receiveLocked(lock(id, null), tripWarehouse, caller);
    } else {
      rejectLocked(row, caller, "Rejected at trip check-in");
      jdbc.sql(
              "SELECT product_id, sum(qty_base) AS qty FROM core.return_lines WHERE return_id = :r GROUP BY product_id")
          .param("r", id)
          .query((rs, n) -> {
            jdbc.sql(
                    "INSERT INTO core.discrepancies (id, tenant_id, discrepancy_type, ref_type, ref_id, warehouse_id,"
                        + " product_id, qty_base, reason, created_by, updated_by) VALUES (:id, :t, 'REJECTED_RETURN',"
                        + " 'RETURN', :ref, :w, :p, :qty, :reason, :actor, :actor)")
                .param("id", Ids.newId())
                .param("t", TenantContext.requireTenantId())
                .param("ref", id)
                .param("w", tripWarehouse)
                .param("p", UUID.fromString(rs.getString("product_id")))
                .param("qty", rs.getLong("qty"))
                .param("reason", "Return rejected at check-in; goods go back to the retailer")
                .param("actor", caller.id())
                .update();
            return null;
          })
          .list();
    }
  }

  /** Changes a line's condition; if the other condition already has a row the two are merged. */
  private void setCondition(UUID returnId, UUID lineId, String condition, CurrentUser caller) {
    record Line(UUID orderLine, long qty, String condition) {}
    Line line =
        jdbc.sql(
                "SELECT order_line_id, qty_base, condition FROM core.return_lines WHERE id = :id AND return_id = :r")
            .param("id", lineId)
            .param("r", returnId)
            .query((rs, n) ->
                new Line(
                    UUID.fromString(rs.getString("order_line_id")),
                    rs.getLong("qty_base"),
                    rs.getString("condition")))
            .optional()
            .orElseThrow(() ->
                ApiException.validation(
                    FieldError.atPointer(
                        "/returns",
                        "NOT_FOUND",
                        "Return line " + lineId + " is not on the return.")));
    if (line.condition().equals(condition)) {
      return;
    }
    UUID other =
        jdbc.sql(
                "SELECT id FROM core.return_lines WHERE return_id = :r AND order_line_id = :l AND condition = :c")
            .param("r", returnId)
            .param("l", line.orderLine())
            .param("c", condition)
            .query((rs, n) -> UUID.fromString(rs.getString("id")))
            .optional()
            .orElse(null);
    if (other == null) {
      jdbc.sql(
              "UPDATE core.return_lines SET condition = :c, updated_at = now(), updated_by = :actor,"
                  + " version = version + 1 WHERE id = :id")
          .param("c", condition)
          .param("actor", caller.id())
          .param("id", lineId)
          .update();
    } else {
      jdbc.sql(
              "UPDATE core.return_lines SET qty_base = qty_base + :q, line_credit_minor = (qty_base + :q) * unit_credit_minor,"
                  + " updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
          .param("q", line.qty())
          .param("actor", caller.id())
          .param("id", other)
          .update();
      jdbc.sql("DELETE FROM core.return_lines WHERE id = :id").param("id", lineId).update();
    }
  }

  private void approveLocked(Row row, CurrentUser caller) {
    requireStatus(row, "REQUESTED");
    boolean self = selfDecision(row, caller);
    jdbc.sql(
            "UPDATE core.returns SET status = 'APPROVED', decided_by = :actor, decided_at = now(), self_approved = :self,"
                + " updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("self", self)
        .param("id", row.id())
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        self ? "return.approved.self" : "return.approved",
        "return",
        row.id(),
        Map.of("status", "REQUESTED"),
        Map.of("status", "APPROVED"),
        null,
        null);
  }

  private void rejectLocked(Row row, CurrentUser caller, String reason) {
    requireStatus(row, "REQUESTED");
    boolean self = selfDecision(row, caller);
    jdbc.sql(
            "UPDATE core.returns SET status = 'REJECTED', decided_by = :actor, decided_at = now(), self_approved = :self,"
                + " rejection_reason = :reason, updated_at = now(), updated_by = :actor, version = version + 1"
                + " WHERE id = :id")
        .param("actor", caller.id())
        .param("self", self)
        .param("reason", reason)
        .param("id", row.id())
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "return.rejected",
        "return",
        row.id(),
        Map.of("status", "REQUESTED"),
        Map.of("status", "REJECTED"),
        reason,
        null);
  }

  private void receiveLocked(Row row, UUID warehouseId, CurrentUser caller) {
    requireStatus(row, "APPROVED");
    UUID approver = Objects.requireNonNull(row.decidedBy());
    AuditWriter.Actor actor = AuditWriter.Actor.user(caller.id());
    StockService.Ref ref = new StockService.Ref("RETURN", row.id());
    long credit = 0;
    List<Object[]> lines =
        jdbc.sql(
                "SELECT product_id, qty_base, condition, line_credit_minor FROM core.return_lines WHERE return_id = :r"
                    + " ORDER BY product_id, condition")
            .param("r", row.id())
            .query((rs, n) ->
                new Object[] {
                  UUID.fromString(rs.getString("product_id")),
                  rs.getLong("qty_base"),
                  rs.getString("condition"),
                  rs.getLong("line_credit_minor")
                })
            .list();
    for (Object[] line : lines) {
      UUID product = (UUID) line[0];
      long qty = (Long) line[1];
      stock.customerReturn(warehouseId, product, qty, ref, actor);
      if (line[2].equals("DAMAGED")) {
        stock.adjust(warehouseId, product, qty, false, ref, "DAMAGED", actor, approver);
      }
      credit += (Long) line[3];
    }
    String creditNo = documents.creditNoteNo();
    if (credit > 0) {
      ledger.post(
          new ReceivableLedger.Entry(
              row.retailerId(),
              "CREDIT_NOTE",
              -credit,
              documents.localDate(clock.instant()),
              creditNo,
              "RETURN",
              row.id(),
              null,
              null),
          actor);
    }
    jdbc.sql(
            "UPDATE core.returns SET status = 'RECEIVED', warehouse_id = :w, received_by = :actor, received_at = now(),"
                + " credit_note_no = :no, credit_total_minor = :credit, updated_at = now(), updated_by = :actor,"
                + " version = version + 1 WHERE id = :id")
        .param("w", warehouseId)
        .param("actor", caller.id())
        .param("no", creditNo)
        .param("credit", credit)
        .param("id", row.id())
        .update();
    audit.record(
        actor,
        "return.received",
        "return",
        row.id(),
        Map.of("status", "APPROVED"),
        Map.of("status", "RECEIVED", "creditNoteNo", creditNo, "creditMinor", credit),
        null,
        null);
  }

  private static void requireStatus(Row row, String expected) {
    if (!row.status().equals(expected)) {
      throw ApiException.withData(
          ErrorCode.RETURN_INVALID_TRANSITION, Map.of("currentStatus", row.status()));
    }
  }

  /** The requester may decide their own return only when they are an Owner and nobody else can. */
  private boolean selfDecision(Row row, CurrentUser caller) {
    if (!row.requestedBy().equals(caller.id())) {
      return false;
    }
    String[] roles =
        Arrays.stream(Role.values())
            .filter(r -> Permissions.of(r).contains(Permissions.RETURNS_APPROVE))
            .map(Role::name)
            .toArray(String[]::new);
    boolean other =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.user_roles r JOIN core.users u ON u.id = r.user_id"
                    + " WHERE r.role = ANY (:roles) AND u.status = 'ACTIVE' AND u.id <> :me)")
            .param("roles", roles)
            .param("me", caller.id())
            .query(Boolean.class)
            .single();
    if (other || !caller.roles().contains(Role.OWNER)) {
      throw new ApiException(ErrorCode.RETURN_SELF_APPROVAL);
    }
    return true;
  }

  /** Locks the return; a null caller skips the data scope (check-in has checked the trip). */
  private Row lock(UUID id, @Nullable CurrentUser caller) {
    Where where = caller == null ? new Where().and("true") : scope(caller);
    where.and("r.id = ?", id);
    return jdbc.sql(
            "SELECT r.id, r.status, r.retailer_id, r.order_id, r.warehouse_id, r.requested_by, r.decided_by, r.trip_id,"
                + " r.currency, r.source FROM core.returns r JOIN core.orders o ON o.id = r.order_id WHERE "
                + where.sql()
                + " FOR UPDATE OF r")
        .params(where.params())
        .query((rs, n) ->
            new Row(
                UUID.fromString(rs.getString("id")),
                rs.getString("status"),
                UUID.fromString(rs.getString("retailer_id")),
                UUID.fromString(rs.getString("order_id")),
                UUID.fromString(rs.getString("warehouse_id")),
                UUID.fromString(rs.getString("requested_by")),
                rs.getString("decided_by") == null
                    ? null
                    : UUID.fromString(rs.getString("decided_by")),
                rs.getString("trip_id") == null ? null : UUID.fromString(rs.getString("trip_id")),
                rs.getString("currency"),
                rs.getString("source")))
        .optional()
        .orElseThrow(ApiException::notFound);
  }

  /** Sales reps see their routes' returns; warehouse managers their warehouses'. */
  private Where scope(CurrentUser caller) {
    Where where = new Where().and("true");
    if (caller.retailerId() != null) {
      where.and("r.retailer_id = ?", caller.retailerId());
    }
    Where routes = DataScopes.ownRoutes(caller, "o.route_id");
    if (routes != null) {
      where.merge(routes);
    }
    if (caller.roles().contains(Role.WAREHOUSE_MANAGER) && !caller.roles().contains(Role.OWNER)) {
      WarehouseScope.limit(where, caller, "r.warehouse_id");
    }
    return where;
  }

  // ------------------------------------------------------------------------------------------
  // View
  // ------------------------------------------------------------------------------------------

  ObjectNode view(UUID id) {
    ObjectNode node = json.createObjectNode();
    if (jdbc.sql(
            "SELECT r.id, r.return_no, r.status, r.source, r.order_id, o.order_no, r.retailer_id, rt.name AS retailer_name,"
                + " r.warehouse_id, r.trip_id, t.trip_no, r.reason, r.requested_by, ru.display_name AS requested_by_name,"
                + " r.created_at, r.decided_by, du.display_name AS decided_by_name, r.decided_at, r.self_approved,"
                + " r.rejection_reason, r.received_by, rcv.display_name AS received_by_name, r.received_at, r.credit_note_no, r.credit_total_minor, r.currency,"
                + " r.version FROM core.returns r JOIN core.orders o ON o.id = r.order_id"
                + " JOIN core.retailers rt ON rt.id = r.retailer_id JOIN core.users ru ON ru.id = r.requested_by"
                + " LEFT JOIN core.users du ON du.id = r.decided_by"
                + " LEFT JOIN core.users rcv ON rcv.id = r.received_by"
                + " LEFT JOIN core.delivery_trips t ON t.id = r.trip_id WHERE r.id = :id")
        .param("id", id)
        .query((rs, n) -> {
          node.put("id", rs.getString("id"));
          node.put("returnNo", rs.getString("return_no"));
          node.put("status", rs.getString("status"));
          node.put("source", rs.getString("source"));
          node.put("orderId", rs.getString("order_id"));
          node.put("orderNo", rs.getString("order_no"));
          node.put("retailerId", rs.getString("retailer_id"));
          node.put("retailerName", rs.getString("retailer_name"));
          node.put("warehouseId", rs.getString("warehouse_id"));
          nullable(node, "tripId", rs.getString("trip_id"));
          nullable(node, "tripNo", rs.getString("trip_no"));
          node.put("reason", rs.getString("reason"));
          ObjectNode requester = node.putObject("requestedBy");
          requester.put("id", rs.getString("requested_by"));
          requester.put("name", rs.getString("requested_by_name"));
          node.put(
              "requestedAt",
              rs.getObject("created_at", java.time.OffsetDateTime.class).toInstant().toString());
          if (rs.getString("decided_by") == null) {
            node.putNull("decidedBy");
            node.putNull("decidedAt");
          } else {
            ObjectNode decider = node.putObject("decidedBy");
            decider.put("id", rs.getString("decided_by"));
            decider.put("name", rs.getString("decided_by_name"));
            node.put(
                "decidedAt",
                rs.getObject("decided_at", java.time.OffsetDateTime.class).toInstant().toString());
          }
          node.put("selfApproved", rs.getBoolean("self_approved"));
          nullable(node, "rejectionReason", rs.getString("rejection_reason"));
          java.time.OffsetDateTime receivedAt =
              rs.getObject("received_at", java.time.OffsetDateTime.class);
          nullable(node, "receivedBy", rs.getString("received_by"));
          nullable(node, "receivedByName", rs.getString("received_by_name"));
          nullable(
              node, "receivedAt", receivedAt == null ? null : receivedAt.toInstant().toString());
          String currency = rs.getString("currency");
          node.put("currency", currency);
          if (rs.getString("credit_note_no") == null) {
            node.putNull("creditNote");
          } else {
            ObjectNode credit = node.putObject("creditNote");
            credit.put("documentNo", rs.getString("credit_note_no"));
            ObjectNode amount = credit.putObject("amount");
            amount.put("amountMinor", rs.getLong("credit_total_minor"));
            amount.put("currency", currency);
          }
          node.put("version", rs.getLong("version"));
          return null;
        })
        .list()
        .isEmpty()) {
      throw ApiException.notFound();
    }
    ArrayNode lines = node.putArray("lines");
    jdbc.sql(
            "SELECT rl.id, rl.order_line_id, rl.product_id, p.sku, p.name, p.base_unit, rl.qty_base, rl.condition,"
                + " rl.unit_credit_minor, rl.line_credit_minor FROM core.return_lines rl"
                + " JOIN core.products p ON p.id = rl.product_id JOIN core.order_lines ol ON ol.id = rl.order_line_id"
                + " WHERE rl.return_id = :id ORDER BY ol.line_no, rl.condition")
        .param("id", id)
        .query((rs, n) -> {
          ObjectNode line = lines.addObject();
          line.put("id", rs.getString("id"));
          line.put("orderLineId", rs.getString("order_line_id"));
          line.put("productId", rs.getString("product_id"));
          line.put("sku", rs.getString("sku"));
          line.put("productName", rs.getString("name"));
          line.put("baseUnit", rs.getString("base_unit"));
          line.put("quantityBase", rs.getLong("qty_base"));
          line.put("condition", rs.getString("condition"));
          line.put("unitCreditMinor", rs.getLong("unit_credit_minor"));
          line.put("lineCreditMinor", rs.getLong("line_credit_minor"));
          return null;
        })
        .list();
    return node;
  }

  private static void nullable(ObjectNode node, String name, @Nullable String value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value);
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
}
