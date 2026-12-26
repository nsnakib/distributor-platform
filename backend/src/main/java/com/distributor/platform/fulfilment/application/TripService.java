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
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.orders.application.OrderLifecycle;
import com.distributor.platform.orders.domain.OrderStatus;
import com.distributor.platform.stock.application.StockService;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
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
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Delivery trips (BE-5.03): one route, one driver, one day (D5). Planning attaches PACKED orders;
 * dispatching is all-or-nothing and posts one DISPATCH movement per product. The trip row is locked
 * first, then its orders in id order; no other path locks a trip after an order, so they cannot
 * deadlock.
 */
@Service
public class TripService {

  private static final Set<String> LIST_PARAMS =
      Set.of(
          "status",
          "tripDate",
          "tripDateFrom",
          "tripDateTo",
          "routeId",
          "driverId",
          "warehouseId",
          "limit",
          "cursor");
  private static final Set<String> STATUSES =
      Set.of("PLANNED", "DISPATCHED", "RETURNED", "CLOSED", "CANCELLED");
  private static final int MAX_ORDERS = 100;

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;
  private final StockService stock;
  private final OrderLifecycle lifecycle;
  private final AuditWriter audit;
  private final Outbox outbox;

  public TripService(
      JdbcClient jdbc,
      JsonMapper json,
      KeysetCursor cursors,
      StockService stock,
      OrderLifecycle lifecycle,
      AuditWriter audit,
      Outbox outbox) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
    this.stock = stock;
    this.lifecycle = lifecycle;
    this.audit = audit;
    this.outbox = outbox;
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
    uuid(params, "routeId", "t.route_id", where);
    uuid(params, "warehouseId", "t.warehouse_id", where);
    date(params, "tripDate", "t.trip_date = ?", where);
    date(params, "tripDateFrom", "t.trip_date >= ?", where);
    date(params, "tripDateTo", "t.trip_date <= ?", where);
    String driver = params.get("driverId");
    if (driver != null) {
      if (driver.equals("me")) {
        where.and("t.driver_id = ?", caller.id());
      } else {
        try {
          where.and("t.driver_id = ?", UUID.fromString(driver));
        } catch (IllegalArgumentException e) {
          throw ApiException.validation(FieldError.atParameter("driverId", "INVALID_FORMAT", null));
        }
      }
    }
    String fingerprint =
        "trips|"
            + params.entrySet().stream()
                .filter(e -> !e.getKey().equals("cursor") && !e.getKey().equals("limit"))
                .sorted(Map.Entry.comparingByKey())
                .toList();
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position at = cursors.decode(cursor, fingerprint, 1);
      String d = where.param(java.sql.Date.valueOf(LocalDate.parse(at.keys().get(0))));
      String id = where.param(at.id());
      where.and("(t.trip_date, t.id) < (" + d + ", " + id + ")");
    }
    List<Object[]> rows =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT "
                        + SUMMARY_COLUMNS
                        + SUMMARY_FROM
                        + " WHERE "
                        + where.sql()
                        + " ORDER BY t.trip_date DESC, t.id DESC LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) ->
                    new Object[] {
                      summary(rs), rs.getString("trip_date"), UUID.fromString(rs.getString("id"))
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

  @PreAuthorize("hasAuthority('" + Permissions.TRIPS_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode get(UUID id) {
    return view(id, CurrentUsers.require());
  }

  // ------------------------------------------------------------------------------------------
  // Planning
  // ------------------------------------------------------------------------------------------

  @PreAuthorize("hasAuthority('" + Permissions.TRIPS_MANAGE + "')")
  @Transactional
  public ObjectNode create(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    unknown(body, Set.of("routeId", "driverId", "tripDate", "vehicleNote", "orderIds"));
    List<FieldError> errors = new ArrayList<>();
    UUID routeId = uuidField(body, "routeId", errors);
    UUID driverId = uuidField(body, "driverId", errors);
    LocalDate tripDate = dateField(body, "tripDate", errors);
    String note = vehicleNote(body, errors);
    List<UUID> orderIds = orderIds(body, errors);
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    UUID warehouseId = routeWarehouse(routeId, caller);
    requireDriver(driverId);
    UUID tripId = Ids.newId();
    long number =
        jdbc.sql("SELECT core.next_document_number('TRIP', '')").query(Long.class).single();
    jdbc.sql(
            "INSERT INTO core.delivery_trips (id, tenant_id, trip_no, route_id, warehouse_id, driver_id,"
                + " vehicle_note, trip_date, created_by, updated_by) VALUES (:id, :t, :no, :route, :w, :driver,"
                + " :note, :date, :actor, :actor)")
        .param("id", tripId)
        .param("t", TenantContext.requireTenantId())
        .param("no", String.format("TR-%06d", number))
        .param("route", routeId)
        .param("w", warehouseId)
        .param("driver", driverId)
        .param("note", note)
        .param("date", java.sql.Date.valueOf(tripDate))
        .param("actor", caller.id())
        .update();
    attach(tripId, routeId, warehouseId, orderIds, caller);
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "trip.planned",
        "delivery_trip",
        tripId,
        null,
        Map.of(
            "routeId",
            routeId.toString(),
            "driverId",
            driverId.toString(),
            "orders",
            orderIds.size()),
        null,
        null);
    return view(tripId, caller);
  }

  @PreAuthorize("hasAuthority('" + Permissions.TRIPS_MANAGE + "')")
  @Transactional
  public ObjectNode patch(UUID id, JsonNode body, @Nullable String ifMatch) {
    CurrentUser caller = CurrentUsers.require();
    Trip trip = lock(id, caller);
    unknown(body, Set.of("driverId", "vehicleNote", "tripDate"));
    ETags.requireMatch(ifMatch, trip.version());
    requirePlanned(trip);
    List<FieldError> errors = new ArrayList<>();
    UUID driver = body.has("driverId") ? uuidField(body, "driverId", errors) : null;
    LocalDate date = body.has("tripDate") ? dateField(body, "tripDate", errors) : null;
    String note = body.has("vehicleNote") ? vehicleNote(body, errors) : trip.vehicleNote();
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    if (driver != null) {
      requireDriver(driver);
    }
    jdbc.sql(
            "UPDATE core.delivery_trips SET driver_id = coalesce(:driver, driver_id),"
                + " trip_date = coalesce(:date, trip_date), vehicle_note = :note, updated_at = now(),"
                + " updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("driver", driver)
        .param("date", date == null ? null : java.sql.Date.valueOf(date))
        .param("note", note)
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "trip.updated",
        "delivery_trip",
        id,
        null,
        null,
        null,
        null);
    return view(id, caller);
  }

  @PreAuthorize("hasAuthority('" + Permissions.TRIPS_MANAGE + "')")
  @Transactional
  public ObjectNode replaceOrders(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Trip trip = lock(id, caller);
    unknown(body, Set.of("orderIds"));
    List<FieldError> errors = new ArrayList<>();
    List<UUID> orderIds = orderIds(body, errors);
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    requirePlanned(trip);
    Set<UUID> current =
        new LinkedHashSet<>(
            jdbc.sql("SELECT order_id FROM core.deliveries WHERE trip_id = :t")
                .param("t", id)
                .query(UUID.class)
                .list());
    List<UUID> added = orderIds.stream().filter(o -> !current.contains(o)).toList();
    jdbc.sql("DELETE FROM core.deliveries WHERE trip_id = :t AND NOT (order_id = ANY(:keep))")
        .param("t", id)
        .param("keep", orderIds.toArray(UUID[]::new))
        .update();
    attach(id, trip.routeId(), trip.warehouseId(), added, caller);
    int sequence = 1;
    for (UUID order : orderIds) {
      jdbc.sql(
              "UPDATE core.deliveries SET stop_sequence = :s, updated_at = now(), updated_by = :actor,"
                  + " version = version + 1 WHERE trip_id = :t AND order_id = :o")
          .param("s", sequence++)
          .param("actor", caller.id())
          .param("t", id)
          .param("o", order)
          .update();
    }
    jdbc.sql(
            "UPDATE core.delivery_trips SET updated_at = now(), updated_by = :actor, version = version + 1"
                + " WHERE id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "trip.orders_replaced",
        "delivery_trip",
        id,
        null,
        Map.of("orders", orderIds.size()),
        null,
        null);
    return view(id, caller);
  }

  @PreAuthorize("hasAuthority('" + Permissions.TRIPS_MANAGE + "')")
  @Transactional
  public ObjectNode cancel(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    Trip trip = lock(id, caller);
    requirePlanned(trip);
    // Nothing went out, so the planned stops are simply dropped; the orders stay PACKED.
    jdbc.sql("DELETE FROM core.deliveries WHERE trip_id = :t").param("t", id).update();
    jdbc.sql(
            "UPDATE core.delivery_trips SET status = 'CANCELLED', updated_at = now(), updated_by = :actor,"
                + " version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "trip.cancelled",
        "delivery_trip",
        id,
        Map.of("status", "PLANNED"),
        Map.of("status", "CANCELLED"),
        null,
        null);
    return view(id, caller);
  }

  // ------------------------------------------------------------------------------------------
  // Dispatch
  // ------------------------------------------------------------------------------------------

  @PreAuthorize("hasAuthority('" + Permissions.TRIPS_MANAGE + "')")
  @Transactional
  public ObjectNode dispatch(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    Trip trip = lock(id, caller);
    requirePlanned(trip);
    List<UUID> orderIds =
        jdbc.sql(
                "SELECT order_id FROM core.deliveries WHERE trip_id = :t ORDER BY stop_sequence, order_id")
            .param("t", id)
            .query((rs, n) -> UUID.fromString(rs.getString("order_id")))
            .list();
    if (orderIds.isEmpty()) {
      throw new ApiException(ErrorCode.TRIP_EMPTY);
    }
    Map<UUID, OrderStatus> statuses = lifecycle.lockAll(orderIds);
    List<String> notPacked =
        orderIds.stream()
            .filter(o -> statuses.get(o) != OrderStatus.PACKED)
            .map(UUID::toString)
            .toList();
    if (!notPacked.isEmpty()) {
      throw ApiException.withData(ErrorCode.TRIP_ORDER_NOT_PACKED, Map.of("orderIds", notPacked));
    }
    Map<UUID, Long> needs = new LinkedHashMap<>();
    for (UUID order : orderIds) {
      UUID delivery =
          jdbc.sql("SELECT id FROM core.deliveries WHERE trip_id = :t AND order_id = :o")
              .param("t", id)
              .param("o", order)
              .query(UUID.class)
              .single();
      jdbc.sql(
              "SELECT id, product_id, coalesce(qty_picked_base, 0) AS picked FROM core.order_lines"
                  + " WHERE order_id = :o ORDER BY line_no")
          .param("o", order)
          .query((rs, n) -> {
            long picked = rs.getLong("picked");
            UUID product = UUID.fromString(rs.getString("product_id"));
            jdbc.sql(
                    "INSERT INTO core.delivery_lines (id, tenant_id, order_id, delivery_id, order_line_id, product_id,"
                        + " qty_dispatched_base, created_by, updated_by) VALUES (:id, :t, :o, :d, :l, :p, :q,"
                        + " :actor, :actor)")
                .param("id", Ids.newId())
                .param("t", TenantContext.requireTenantId())
                .param("o", order)
                .param("d", delivery)
                .param("l", UUID.fromString(rs.getString("id")))
                .param("p", product)
                .param("q", picked)
                .param("actor", caller.id())
                .update();
            if (picked > 0) {
              needs.merge(product, picked, Long::sum);
            }
            return null;
          })
          .list();
      lifecycle.move(order, OrderStatus.PACKED, OrderStatus.Action.DISPATCH, caller, null);
    }
    stock.dispatch(
        trip.warehouseId(),
        needs.entrySet().stream()
            .map(e -> new StockService.Need(e.getKey(), e.getValue()))
            .toList(),
        new StockService.Ref("TRIP", id),
        AuditWriter.Actor.user(caller.id()));
    jdbc.sql(
            "UPDATE core.delivery_trips SET status = 'DISPATCHED', dispatched_at = now(), dispatched_by = :actor,"
                + " updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "trip.dispatched",
        "delivery_trip",
        id,
        Map.of("status", "PLANNED"),
        Map.of("status", "DISPATCHED", "orders", orderIds.size()),
        null,
        null);
    outbox.publish(
        "delivery_trip",
        id,
        "trip.dispatched.v1",
        Map.of("tripId", id.toString(), "actorId", caller.id().toString()));
    return view(id, caller);
  }

  // ------------------------------------------------------------------------------------------
  // Internals
  // ------------------------------------------------------------------------------------------

  private record Trip(
      UUID id,
      UUID routeId,
      UUID warehouseId,
      String status,
      @Nullable String vehicleNote,
      long version) {}

  private Trip lock(UUID id, CurrentUser caller) {
    Where where = visible(caller).and("t.id = ?", id);
    return jdbc.sql(
            "SELECT t.id, t.route_id, t.warehouse_id, t.status, t.vehicle_note, t.version FROM core.delivery_trips t"
                + " WHERE "
                + where.sql()
                + " FOR UPDATE OF t")
        .params(where.params())
        .query((rs, n) ->
            new Trip(
                UUID.fromString(rs.getString("id")),
                UUID.fromString(rs.getString("route_id")),
                UUID.fromString(rs.getString("warehouse_id")),
                rs.getString("status"),
                rs.getString("vehicle_note"),
                rs.getLong("version")))
        .optional()
        .orElseThrow(ApiException::notFound);
  }

  private static void requirePlanned(Trip trip) {
    if (!trip.status().equals("PLANNED")) {
      throw ApiException.withData(
          ErrorCode.TRIP_INVALID_TRANSITION, Map.of("currentStatus", trip.status()));
    }
  }

  /** Managers see the warehouses assigned to them; drivers see their own trips. */
  private Where visible(CurrentUser caller) {
    Where where = new Where();
    if (caller.permissions().contains(Permissions.TRIPS_MANAGE)) {
      WarehouseScope.limit(where, caller, "t.warehouse_id");
    } else if (!caller.roles().contains(Role.OWNER)) {
      where.and("t.driver_id = ?", caller.id());
    }
    return where;
  }

  private UUID routeWarehouse(UUID routeId, CurrentUser caller) {
    UUID warehouse =
        jdbc.sql("SELECT warehouse_id FROM core.routes WHERE id = :id AND status = 'ACTIVE'")
            .param("id", routeId)
            .query(UUID.class)
            .optional()
            .orElseThrow(() ->
                ApiException.validation(
                    FieldError.atPointer("/routeId", "NOT_FOUND", "Choose an active route.")));
    if (!caller.roles().contains(Role.OWNER)) {
      Boolean ok =
          jdbc.sql(
                  "SELECT EXISTS (SELECT 1 FROM core.user_warehouses WHERE user_id = :u AND warehouse_id = :w)")
              .param("u", caller.id())
              .param("w", warehouse)
              .query(Boolean.class)
              .single();
      if (!ok) {
        throw new ApiException(ErrorCode.PERMISSION_DENIED);
      }
    }
    return warehouse;
  }

  private void requireDriver(UUID driverId) {
    boolean ok =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.users u WHERE u.id = :u AND u.status = 'ACTIVE'"
                    + " AND u.user_type = 'STAFF' AND EXISTS (SELECT 1 FROM core.user_roles r WHERE r.user_id = u.id"
                    + " AND r.role IN ('OWNER','WAREHOUSE_MANAGER','DELIVERY_STAFF')))")
            .param("u", driverId)
            .query(Boolean.class)
            .single();
    if (!ok) {
      throw ApiException.validation(
          FieldError.atPointer("/driverId", "INVALID_VALUE", "Choose an active delivery user."));
    }
  }

  /** Adds the orders as pending stops after the existing ones, after checking every rule. */
  private void attach(
      UUID tripId, UUID routeId, UUID warehouseId, List<UUID> orderIds, CurrentUser caller) {
    if (orderIds.isEmpty()) {
      return;
    }
    Map<UUID, OrderStatus> statuses = lifecycle.lockAll(orderIds);
    List<String> missing =
        orderIds.stream().filter(o -> !statuses.containsKey(o)).map(UUID::toString).toList();
    if (!missing.isEmpty()) {
      throw ApiException.validation(
          FieldError.atPointer("/orderIds", "NOT_FOUND", "These orders do not exist: " + missing));
    }
    List<String> notPacked =
        orderIds.stream()
            .filter(o -> statuses.get(o) != OrderStatus.PACKED)
            .map(UUID::toString)
            .toList();
    if (!notPacked.isEmpty()) {
      throw ApiException.withData(ErrorCode.TRIP_ORDER_NOT_PACKED, Map.of("orderIds", notPacked));
    }
    record Info(UUID route, UUID warehouse, String currency) {}
    Map<UUID, Info> info = new LinkedHashMap<>();
    jdbc.sql("SELECT id, route_id, warehouse_id, currency FROM core.orders WHERE id = ANY(:ids)")
        .param("ids", orderIds.toArray(UUID[]::new))
        .query((rs, n) -> {
          info.put(
              UUID.fromString(rs.getString("id")),
              new Info(
                  UUID.fromString(rs.getString("route_id")),
                  UUID.fromString(rs.getString("warehouse_id")),
                  rs.getString("currency")));
          return null;
        })
        .list();
    List<String> wrongRoute =
        orderIds.stream()
            .filter(o -> !Objects.requireNonNull(info.get(o)).route().equals(routeId))
            .map(UUID::toString)
            .toList();
    if (!wrongRoute.isEmpty()) {
      throw ApiException.withData(
          ErrorCode.TRIP_ORDER_ROUTE_MISMATCH, Map.of("orderIds", wrongRoute));
    }
    List<String> wrongWarehouse =
        orderIds.stream()
            .filter(o -> !Objects.requireNonNull(info.get(o)).warehouse().equals(warehouseId))
            .map(UUID::toString)
            .toList();
    if (!wrongWarehouse.isEmpty()) {
      throw ApiException.withData(
          ErrorCode.TRIP_ORDER_WAREHOUSE_MISMATCH, Map.of("orderIds", wrongWarehouse));
    }
    List<String> planned =
        jdbc.sql(
                "SELECT order_id FROM core.deliveries WHERE order_id = ANY(:ids) AND status = 'PENDING'")
            .param("ids", orderIds.toArray(UUID[]::new))
            .query((rs, n) -> rs.getString("order_id"))
            .list();
    if (!planned.isEmpty()) {
      throw ApiException.withData(
          ErrorCode.TRIP_ORDER_ALREADY_PLANNED, Map.of("orderIds", planned));
    }
    int sequence =
        jdbc.sql("SELECT coalesce(max(stop_sequence), 0) FROM core.deliveries WHERE trip_id = :t")
            .param("t", tripId)
            .query(Integer.class)
            .single();
    for (UUID order : orderIds) {
      int attempt =
          jdbc.sql(
                  "SELECT coalesce(max(attempt_no), 0) + 1 FROM core.deliveries WHERE order_id = :o")
              .param("o", order)
              .query(Integer.class)
              .single();
      jdbc.sql(
              "INSERT INTO core.deliveries (id, tenant_id, trip_id, order_id, attempt_no, stop_sequence, currency,"
                  + " created_by, updated_by) VALUES (:id, :t, :trip, :o, :a, :s, :c, :actor, :actor)")
          .param("id", Ids.newId())
          .param("t", TenantContext.requireTenantId())
          .param("trip", tripId)
          .param("o", order)
          .param("a", attempt)
          .param("s", ++sequence)
          .param("c", Objects.requireNonNull(info.get(order)).currency())
          .param("actor", caller.id())
          .update();
    }
  }

  // ---------------------------------------------------------------- views

  private static final String SUMMARY_COLUMNS =
      "t.id, t.trip_no, t.route_id, t.warehouse_id, t.driver_id, t.vehicle_note, t.trip_date::text AS trip_date,"
          + " t.status, t.dispatched_at, t.returned_at, t.closed_at, t.version, r.name AS route_name,"
          + " u.display_name AS driver_name,"
          + " (SELECT count(*) FROM core.deliveries d WHERE d.trip_id = t.id) AS stop_count";

  private static final String SUMMARY_FROM =
      " FROM core.delivery_trips t JOIN core.routes r ON r.id = t.route_id"
          + " JOIN core.users u ON u.id = t.driver_id";

  private ObjectNode summary(ResultSet rs) throws SQLException {
    ObjectNode node = json.createObjectNode();
    node.put("id", rs.getString("id"));
    node.put("tripNo", rs.getString("trip_no"));
    node.put("routeId", rs.getString("route_id"));
    node.put("routeName", rs.getString("route_name"));
    node.put("warehouseId", rs.getString("warehouse_id"));
    node.put("driverId", rs.getString("driver_id"));
    node.put("driverName", rs.getString("driver_name"));
    String vehicle = rs.getString("vehicle_note");
    if (vehicle == null) {
      node.putNull("vehicleNote");
    } else {
      node.put("vehicleNote", vehicle);
    }
    node.put("tripDate", rs.getString("trip_date"));
    node.put("status", rs.getString("status"));
    node.put("stopCount", rs.getInt("stop_count"));
    putInstant(node, "dispatchedAt", rs, "dispatched_at");
    putInstant(node, "returnedAt", rs, "returned_at");
    putInstant(node, "closedAt", rs, "closed_at");
    node.put("version", rs.getLong("version"));
    return node;
  }

  private ObjectNode view(UUID id, CurrentUser caller) {
    Where where = visible(caller).and("t.id = ?", id);
    ObjectNode node =
        jdbc.sql("SELECT " + SUMMARY_COLUMNS + SUMMARY_FROM + " WHERE " + where.sql())
            .params(where.params())
            .query((rs, n) -> summary(rs))
            .optional()
            .orElseThrow(ApiException::notFound);
    ArrayNode deliveries = node.putArray("deliveries");
    jdbc.sql(
            "SELECT d.id, d.order_id, d.stop_sequence, d.status, d.attempt_no, o.order_no, o.status AS order_status,"
                + " rt.id AS retailer_id, rt.name AS retailer_name, rt.phone_e164, rt.address_line1, rt.address_line2,"
                + " rt.city, rt.region_name, rt.postal_code FROM core.deliveries d"
                + " JOIN core.orders o ON o.id = d.order_id JOIN core.retailers rt ON rt.id = o.retailer_id"
                + " WHERE d.trip_id = :t ORDER BY d.stop_sequence, d.id")
        .param("t", id)
        .query((rs, n) -> {
          ObjectNode d = deliveries.addObject();
          d.put("id", rs.getString("id"));
          d.put("orderId", rs.getString("order_id"));
          d.put("orderNo", rs.getString("order_no"));
          d.put("orderStatus", rs.getString("order_status"));
          d.put("stopSequence", rs.getInt("stop_sequence"));
          d.put("attemptNo", rs.getInt("attempt_no"));
          d.put("status", rs.getString("status"));
          ObjectNode retailer = d.putObject("retailer");
          retailer.put("id", rs.getString("retailer_id"));
          retailer.put("name", rs.getString("retailer_name"));
          for (String[] c :
              new String[][] {
                {"phone", "phone_e164"},
                {"addressLine1", "address_line1"},
                {"addressLine2", "address_line2"},
                {"city", "city"},
                {"region", "region_name"},
                {"postalCode", "postal_code"}
              }) {
            String value = rs.getString(c[1]);
            if (value == null) {
              retailer.putNull(c[0]);
            } else {
              retailer.put(c[0], value);
            }
          }
          ArrayNode lines = d.putArray("lines");
          jdbc.sql(
                  "SELECT ol.id, ol.product_id, ol.is_free, coalesce(ol.qty_picked_base, 0) AS picked, p.sku, p.name,"
                      + " p.base_unit FROM core.order_lines ol JOIN core.products p ON p.id = ol.product_id"
                      + " WHERE ol.order_id = :o ORDER BY ol.line_no")
              .param("o", UUID.fromString(rs.getString("order_id")))
              .query((lr, ln) -> {
                ObjectNode line = lines.addObject();
                line.put("orderLineId", lr.getString("id"));
                line.put("productId", lr.getString("product_id"));
                line.put("sku", lr.getString("sku"));
                line.put("productName", lr.getString("name"));
                line.put("baseUnit", lr.getString("base_unit"));
                line.put("isFree", lr.getBoolean("is_free"));
                line.put("quantityBase", lr.getLong("picked"));
                return null;
              })
              .list();
          return null;
        })
        .list();
    return node;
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

  // ---------------------------------------------------------------- input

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

  private static UUID uuidField(JsonNode body, String name, List<FieldError> errors) {
    JsonNode node = body.get(name);
    try {
      if (node != null && node.isString()) {
        return UUID.fromString(node.asString());
      }
    } catch (IllegalArgumentException e) {
      // reported below
    }
    errors.add(FieldError.atPointer("/" + name, "INVALID_FORMAT", "Use an id."));
    return new UUID(0, 0);
  }

  private static LocalDate dateField(JsonNode body, String name, List<FieldError> errors) {
    JsonNode node = body.get(name);
    try {
      if (node != null && node.isString()) {
        return LocalDate.parse(node.asString());
      }
    } catch (DateTimeParseException e) {
      // reported below
    }
    errors.add(FieldError.atPointer("/" + name, "INVALID_FORMAT", "Use a date like 2026-12-15."));
    return LocalDate.EPOCH;
  }

  private static @Nullable String vehicleNote(JsonNode body, List<FieldError> errors) {
    JsonNode node = body.get("vehicleNote");
    if (node == null || node.isNull()) {
      return null;
    }
    if (!node.isString() || node.asString().length() > 200) {
      errors.add(FieldError.atPointer("/vehicleNote", "LENGTH", "Use up to 200 characters."));
      return null;
    }
    return node.asString().isBlank() ? null : node.asString().trim();
  }

  private static List<UUID> orderIds(JsonNode body, List<FieldError> errors) {
    JsonNode node = body.get("orderIds");
    List<UUID> out = new ArrayList<>();
    if (node == null || !node.isArray() || node.size() > MAX_ORDERS) {
      errors.add(
          FieldError.atPointer(
              "/orderIds",
              "INVALID_VALUE",
              "Send a list of at most " + MAX_ORDERS + " order ids."));
      return out;
    }
    Set<UUID> seen = new LinkedHashSet<>();
    for (int i = 0; i < node.size(); i++) {
      try {
        UUID id = UUID.fromString(node.get(i).asString());
        if (!seen.add(id)) {
          errors.add(
              FieldError.atPointer("/orderIds/" + i, "DUPLICATE", "This order is listed twice."));
        }
        out.add(id);
      } catch (IllegalArgumentException | NullPointerException e) {
        errors.add(FieldError.atPointer("/orderIds/" + i, "INVALID_FORMAT", "Use an id."));
      }
    }
    return out;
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

  private static void date(Map<String, String> params, String name, String clause, Where where) {
    String raw = params.get(name);
    if (raw != null) {
      try {
        where.and(clause, java.sql.Date.valueOf(LocalDate.parse(raw)));
      } catch (DateTimeParseException e) {
        throw ApiException.validation(
            FieldError.atParameter(name, "INVALID_FORMAT", "Use a date like 2026-12-15."));
      }
    }
  }
}
