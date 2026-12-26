package com.distributor.platform.fulfilment.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.orders.application.OrderLifecycle;
import com.distributor.platform.stock.application.StockService;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Coming back and checking in (BE-6.03; D24, D25, D29, D44). The driver marks the trip returned
 * once every stop is resolved; the warehouse manager then counts what came back. Counted goods are
 * posted as DELIVERY_RETURN, every count difference opens a CHECK_IN_VARIANCE discrepancy, and the
 * visit returns collected on the trip are approved or rejected in the same transaction.
 */
@Service
public class TripCheckInService {

  private static final Set<String> DECISIONS = Set.of("APPROVE", "REJECT");
  private static final Set<String> CONDITIONS = Set.of("GOOD", "DAMAGED");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final StockService stock;
  private final OrderLifecycle lifecycle;
  private final ReturnService returns;
  private final TripService trips;
  private final AuditWriter audit;

  public TripCheckInService(
      JdbcClient jdbc,
      JsonMapper json,
      StockService stock,
      OrderLifecycle lifecycle,
      ReturnService returns,
      TripService trips,
      AuditWriter audit) {
    this.jdbc = jdbc;
    this.json = json;
    this.stock = stock;
    this.lifecycle = lifecycle;
    this.returns = returns;
    this.trips = trips;
    this.audit = audit;
  }

  private record Trip(
      UUID id, String status, UUID warehouseId, UUID driverId, String tripNo, long version) {}

  // ------------------------------------------------------------------------------------------
  // Mark returned
  // ------------------------------------------------------------------------------------------

  @PreAuthorize(
      "hasAnyAuthority('"
          + Permissions.DELIVERIES_PERFORM
          + "','"
          + Permissions.TRIPS_MANAGE
          + "')")
  @Transactional
  public ObjectNode markReturned(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    Trip trip = lock(id, caller, false);
    if (!trip.status().equals("DISPATCHED")) {
      throw ApiException.withData(
          ErrorCode.TRIP_INVALID_TRANSITION, Map.of("currentStatus", trip.status()));
    }
    List<String> unresolved =
        jdbc.sql(
                "SELECT id FROM core.deliveries WHERE trip_id = :t AND status = 'PENDING' ORDER BY stop_sequence")
            .param("t", id)
            .query((rs, n) -> rs.getString("id"))
            .list();
    if (!unresolved.isEmpty()) {
      throw ApiException.withData(
          ErrorCode.DELIVERIES_UNRESOLVED, Map.of("deliveryIds", unresolved));
    }
    jdbc.sql(
            "UPDATE core.delivery_trips SET status = 'RETURNED', returned_at = now(), returned_by = :actor,"
                + " updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "trip.returned",
        "delivery_trip",
        id,
        Map.of("status", "DISPATCHED"),
        Map.of("status", "RETURNED"),
        null,
        null);
    return trips.get(id);
  }

  // ------------------------------------------------------------------------------------------
  // Check-in sheet
  // ------------------------------------------------------------------------------------------

  @PreAuthorize("hasAuthority('" + Permissions.TRIPS_MANAGE + "')")
  @Transactional(readOnly = true)
  public ObjectNode sheet(UUID id) {
    Trip trip = read(id, CurrentUsers.require());
    if (!Set.of("DISPATCHED", "RETURNED", "CLOSED").contains(trip.status())) {
      throw ApiException.withData(
          ErrorCode.TRIP_INVALID_TRANSITION, Map.of("currentStatus", trip.status()));
    }
    return sheetOf(trip);
  }

  private ObjectNode sheetOf(Trip trip) {
    ObjectNode node = json.createObjectNode();
    node.put("tripId", trip.id().toString());
    node.put("tripNo", trip.tripNo());
    node.put("status", trip.status());
    node.put("warehouseId", trip.warehouseId().toString());
    node.put("version", trip.version());
    Map<UUID, ObjectNode> reasons = new LinkedHashMap<>();
    jdbc.sql(
            "SELECT dl.product_id, dl.undelivered_reason AS reason, sum(coalesce(dl.qty_undelivered_base, dl.qty_dispatched_base)) AS qty"
                + " FROM core.deliveries d JOIN core.delivery_lines dl ON dl.delivery_id = d.id WHERE d.trip_id = :t"
                + " GROUP BY dl.product_id, dl.undelivered_reason")
        .param("t", trip.id())
        .query((rs, n) -> {
          long qty = rs.getLong("qty");
          if (qty > 0) {
            String reason = rs.getString("reason");
            reasons
                .computeIfAbsent(
                    UUID.fromString(rs.getString("product_id")), k -> json.createObjectNode())
                .put(reason == null ? "NOT_DELIVERED" : reason, qty);
          }
          return null;
        })
        .list();
    ArrayNode expected = node.putArray("expected");
    jdbc.sql(
            "SELECT v.product_id, p.sku, p.name, p.base_unit, v.expected_back_base, v.counted_base, v.variance_base"
                + " FROM core.trip_checkin_variances(:t) v JOIN core.products p ON p.id = v.product_id ORDER BY p.sku")
        .param("t", trip.id())
        .query((rs, n) -> {
          ObjectNode item = expected.addObject();
          UUID product = UUID.fromString(rs.getString("product_id"));
          item.put("productId", product.toString());
          item.put("sku", rs.getString("sku"));
          item.put("productName", rs.getString("name"));
          item.put("baseUnit", rs.getString("base_unit"));
          item.put("expectedBackBase", rs.getLong("expected_back_base"));
          long counted = rs.getLong("counted_base");
          if (rs.wasNull()) {
            item.putNull("countedBase");
            item.putNull("varianceBase");
          } else {
            item.put("countedBase", counted);
            item.put("varianceBase", rs.getLong("variance_base"));
          }
          item.set("byReason", reasons.getOrDefault(product, json.createObjectNode()));
          return null;
        })
        .list();
    ArrayNode visits = node.putArray("returns");
    for (UUID returnId :
        jdbc.sql(
                "SELECT id FROM core.returns WHERE trip_id = :t AND source = 'VISIT' ORDER BY created_at, id")
            .param("t", trip.id())
            .query((rs, n) -> UUID.fromString(rs.getString("id")))
            .list()) {
      visits.add(returns.view(returnId));
    }
    return node;
  }

  // ------------------------------------------------------------------------------------------
  // Check-in
  // ------------------------------------------------------------------------------------------

  private record Count(UUID productId, long counted, int index) {}

  private record Decision(
      UUID returnId, boolean approve, Map<UUID, String> conditions, int index) {}

  @PreAuthorize("hasAuthority('" + Permissions.TRIPS_MANAGE + "')")
  @Transactional
  public ObjectNode checkIn(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Trip trip = lock(id, caller, true);
    if (!trip.status().equals("RETURNED")) {
      throw ApiException.withData(
          ErrorCode.TRIP_INVALID_TRANSITION, Map.of("currentStatus", trip.status()));
    }
    List<UUID> orderIds =
        jdbc.sql("SELECT order_id FROM core.deliveries WHERE trip_id = :t ORDER BY order_id")
            .param("t", id)
            .query((rs, n) -> UUID.fromString(rs.getString("order_id")))
            .list();
    lifecycle.lockAll(orderIds);

    List<FieldError> errors = new ArrayList<>();
    Inputs.object(body, "", Set.of("lines", "returns"), errors);
    List<Count> counts = parseCounts(body, errors);
    List<Decision> decisions = parseDecisions(body, errors);
    Inputs.throwIf(errors);

    Map<UUID, Long> expected = new LinkedHashMap<>();
    jdbc.sql(
            "SELECT product_id, expected_back_base FROM core.trip_checkin_variances(:t) WHERE expected_back_base > 0")
        .param("t", id)
        .query((rs, n) -> {
          expected.put(
              UUID.fromString(rs.getString("product_id")), rs.getLong("expected_back_base"));
          return null;
        })
        .list();
    Map<UUID, Long> counted = new LinkedHashMap<>();
    for (Count count : counts) {
      if (!expected.containsKey(count.productId())) {
        errors.add(
            FieldError.atPointer(
                "/lines/" + count.index() + "/productId",
                "NOT_EXPECTED",
                "This product was not expected back on the trip."));
      } else if (counted.put(count.productId(), count.counted()) != null) {
        errors.add(
            FieldError.atPointer(
                "/lines/" + count.index() + "/productId",
                "DUPLICATE",
                "This product is listed twice."));
      }
    }
    Set<UUID> open =
        new LinkedHashSet<>(
            jdbc.sql(
                    "SELECT id FROM core.returns WHERE trip_id = :t AND source = 'VISIT' AND status = 'REQUESTED'"
                        + " ORDER BY id")
                .param("t", id)
                .query((rs, n) -> UUID.fromString(rs.getString("id")))
                .list());
    Set<UUID> decided = new LinkedHashSet<>();
    for (Decision decision : decisions) {
      if (!open.contains(decision.returnId())) {
        errors.add(
            FieldError.atPointer(
                "/returns/" + decision.index() + "/returnId",
                "NOT_FOUND",
                "This return is not waiting for a decision on this trip."));
      } else if (!decided.add(decision.returnId())) {
        errors.add(
            FieldError.atPointer(
                "/returns/" + decision.index() + "/returnId",
                "DUPLICATE",
                "This return is listed twice."));
      }
    }
    Inputs.throwIf(errors);
    List<String> missingProducts =
        expected.keySet().stream()
            .filter(p -> !counted.containsKey(p))
            .map(UUID::toString)
            .toList();
    List<String> missingReturns =
        open.stream().filter(r -> !decided.contains(r)).map(UUID::toString).toList();
    if (!missingProducts.isEmpty() || !missingReturns.isEmpty()) {
      throw ApiException.withData(
          ErrorCode.TRIP_CHECK_IN_INCOMPLETE,
          Map.of("missingProductIds", missingProducts, "missingReturnIds", missingReturns));
    }

    AuditWriter.Actor actor = AuditWriter.Actor.user(caller.id());
    // Delivery lines get what was counted, front to back, never more than each line's share.
    jdbc.sql(
            "UPDATE core.delivery_lines dl SET qty_returned_base = 0, updated_at = now(), updated_by = :actor,"
                + " version = dl.version + 1 FROM core.deliveries d WHERE d.id = dl.delivery_id AND d.trip_id = :t")
        .param("actor", caller.id())
        .param("t", id)
        .update();
    ArrayNode variances = json.createArrayNode();
    for (Map.Entry<UUID, Long> entry : expected.entrySet()) {
      UUID product = entry.getKey();
      long expectedBack = entry.getValue();
      long actual = Objects.requireNonNull(counted.get(product));
      long left = actual;
      List<Object[]> lines =
          jdbc.sql(
                  "SELECT dl.id, coalesce(dl.qty_undelivered_base, dl.qty_dispatched_base) AS undelivered"
                      + " FROM core.delivery_lines dl JOIN core.deliveries d ON d.id = dl.delivery_id"
                      + " WHERE d.trip_id = :t AND dl.product_id = :p ORDER BY d.stop_sequence, dl.id")
              .param("t", id)
              .param("p", product)
              .query((rs, n) ->
                  new Object[] {UUID.fromString(rs.getString("id")), rs.getLong("undelivered")})
              .list();
      for (Object[] line : lines) {
        long share = Math.min(left, (Long) line[1]);
        if (share > 0) {
          jdbc.sql("UPDATE core.delivery_lines SET qty_returned_base = :q WHERE id = :id")
              .param("q", share)
              .param("id", (UUID) line[0])
              .update();
          left -= share;
        }
      }
      if (actual > 0) {
        stock.deliveryReturn(
            trip.warehouseId(), product, actual, new StockService.Ref("TRIP", id), actor);
      }
      long variance = actual - expectedBack;
      if (variance != 0) {
        String reason =
            "Counted "
                + actual
                + " of "
                + expectedBack
                + " expected ("
                + Math.abs(variance)
                + (variance < 0 ? " missing)" : " extra)");
        UUID discrepancy = Ids.newId();
        jdbc.sql(
                "INSERT INTO core.discrepancies (id, tenant_id, discrepancy_type, ref_type, ref_id, warehouse_id,"
                    + " product_id, qty_base, reason, created_by, updated_by) VALUES (:id, :t, 'CHECK_IN_VARIANCE',"
                    + " 'TRIP', :ref, :w, :p, :qty, :reason, :actor, :actor)")
            .param("id", discrepancy)
            .param("t", TenantContext.requireTenantId())
            .param("ref", id)
            .param("w", trip.warehouseId())
            .param("p", product)
            .param("qty", Math.abs(variance))
            .param("reason", reason)
            .param("actor", caller.id())
            .update();
        ObjectNode item = variances.addObject();
        item.put("discrepancyId", discrepancy.toString());
        item.put("productId", product.toString());
        item.put("varianceBase", variance);
      }
    }
    for (Decision decision : decisions) {
      returns.checkInDecision(
          decision.returnId(),
          id,
          trip.warehouseId(),
          decision.approve(),
          decision.conditions(),
          caller);
    }
    jdbc.sql(
            "UPDATE core.delivery_trips SET status = 'CLOSED', closed_at = now(), closed_by = :actor, updated_at = now(),"
                + " updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        actor,
        "trip.checked_in",
        "delivery_trip",
        id,
        Map.of("status", "RETURNED"),
        Map.of(
            "status", "CLOSED", "variances", variances.size(), "returnsDecided", decisions.size()),
        null,
        null);
    Trip closed = read(id, caller);
    ObjectNode result = sheetOf(closed);
    result.set("variances", variances);
    return result;
  }

  private static List<Count> parseCounts(JsonNode body, List<FieldError> errors) {
    List<Count> out = new ArrayList<>();
    JsonNode node = body.isObject() ? body.get("lines") : null;
    if (node == null || node.isNull()) {
      return out;
    }
    if (!node.isArray() || node.size() > 500) {
      errors.add(
          FieldError.atPointer("/lines", "INVALID_VALUE", "Send a list of up to 500 lines."));
      return out;
    }
    for (int i = 0; i < node.size(); i++) {
      JsonNode line = node.get(i);
      String pointer = "/lines/" + i;
      Inputs.object(line, pointer, Set.of("productId", "countedBase"), errors);
      if (!line.isObject()) {
        continue;
      }
      UUID product = Inputs.uuid(line, "productId", pointer, errors);
      long counted = Inputs.quantity(line, "countedBase", pointer, true, errors);
      if (product != null) {
        out.add(new Count(product, counted, i));
      }
    }
    return out;
  }

  private static List<Decision> parseDecisions(JsonNode body, List<FieldError> errors) {
    List<Decision> out = new ArrayList<>();
    JsonNode node = body.isObject() ? body.get("returns") : null;
    if (node == null || node.isNull()) {
      return out;
    }
    if (!node.isArray() || node.size() > 200) {
      errors.add(
          FieldError.atPointer("/returns", "INVALID_VALUE", "Send a list of up to 200 returns."));
      return out;
    }
    for (int i = 0; i < node.size(); i++) {
      JsonNode item = node.get(i);
      String pointer = "/returns/" + i;
      Inputs.object(item, pointer, Set.of("returnId", "decision", "lines"), errors);
      if (!item.isObject()) {
        continue;
      }
      UUID returnId = Inputs.uuid(item, "returnId", pointer, errors);
      String decision = Inputs.choice(item, "decision", pointer, DECISIONS, true, errors);
      Map<UUID, String> conditions = new LinkedHashMap<>();
      JsonNode lines = item.get("lines");
      if (lines != null && !lines.isNull()) {
        if (!lines.isArray()) {
          errors.add(FieldError.atPointer(pointer + "/lines", "INVALID_VALUE", "Send a list."));
        } else {
          for (int j = 0; j < lines.size(); j++) {
            JsonNode line = lines.get(j);
            String linePointer = pointer + "/lines/" + j;
            Inputs.object(line, linePointer, Set.of("returnLineId", "condition"), errors);
            if (!line.isObject()) {
              continue;
            }
            UUID lineId = Inputs.uuid(line, "returnLineId", linePointer, errors);
            String condition =
                Inputs.choice(line, "condition", linePointer, CONDITIONS, true, errors);
            if (lineId != null && condition != null) {
              conditions.put(lineId, condition);
            }
          }
        }
      }
      if (returnId != null && decision != null) {
        out.add(new Decision(returnId, decision.equals("APPROVE"), conditions, i));
      }
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------
  // Internals
  // ------------------------------------------------------------------------------------------

  private Trip lock(UUID id, CurrentUser caller, boolean managerOnly) {
    return load(id, caller, true, managerOnly);
  }

  private Trip read(UUID id, CurrentUser caller) {
    return load(id, caller, false, true);
  }

  private Trip load(UUID id, CurrentUser caller, boolean lock, boolean managerOnly) {
    Trip trip =
        jdbc.sql(
                "SELECT id, status, warehouse_id, driver_id, trip_no, version FROM core.delivery_trips WHERE id = :id"
                    + (lock ? " FOR UPDATE" : ""))
            .param("id", id)
            .query((rs, n) ->
                new Trip(
                    UUID.fromString(rs.getString("id")),
                    rs.getString("status"),
                    UUID.fromString(rs.getString("warehouse_id")),
                    UUID.fromString(rs.getString("driver_id")),
                    rs.getString("trip_no"),
                    rs.getLong("version")))
            .optional()
            .orElseThrow(ApiException::notFound);
    boolean manager = caller.permissions().contains(Permissions.TRIPS_MANAGE);
    if (manager) {
      if (!caller.roles().contains(Role.OWNER)) {
        boolean assigned =
            jdbc.sql(
                    "SELECT EXISTS (SELECT 1 FROM core.user_warehouses WHERE user_id = :u AND warehouse_id = :w)")
                .param("u", caller.id())
                .param("w", trip.warehouseId())
                .query(Boolean.class)
                .single();
        if (!assigned) {
          throw ApiException.notFound();
        }
      }
    } else if (managerOnly || !trip.driverId().equals(caller.id())) {
      throw ApiException.notFound();
    }
    return trip;
  }
}
