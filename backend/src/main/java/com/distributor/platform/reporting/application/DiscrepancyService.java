package com.distributor.platform.reporting.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Discrepancies: things that did not add up, found by picking, check-in and reconciliation. */
@Service
public class DiscrepancyService {

  static final Set<String> TYPES =
      Set.of("SHORT_PICK", "CHECK_IN_VARIANCE", "REJECTED_RETURN", "ADJUSTMENT", "RECONCILIATION");
  static final Set<String> RESOLUTIONS =
      Set.of("WRITTEN_OFF", "FOUND", "CHARGED_TO_STAFF", "SUPPLIER_CLAIM", "NO_ACTION");
  private static final Set<String> LIST_PARAMS =
      Set.of(
          "status",
          "type",
          "warehouseId",
          "productId",
          "createdFrom",
          "createdTo",
          "limit",
          "cursor");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;
  private final AuditWriter audit;

  public DiscrepancyService(
      JdbcClient jdbc, JsonMapper json, KeysetCursor cursors, AuditWriter audit) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
    this.audit = audit;
  }

  @PreAuthorize("hasAuthority('discrepancies.read')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    List<FieldError> errors = new ArrayList<>();
    params.keySet().stream()
        .filter(n -> !LIST_PARAMS.contains(n))
        .forEach(n ->
            errors.add(FieldError.atParameter(n, "UNKNOWN_FIELD", "This filter does not exist.")));
    int limit = 0;
    try {
      limit =
          Limits.pageSize(
              params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      errors.add(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
    Where where = new Where().and("true");
    where.and("d.tenant_id = core.current_tenant_id()");
    String status = params.get("status");
    if (status != null) {
      if (status.equals("OPEN") || status.equals("RESOLVED")) {
        where.and("d.status = ?", status);
      } else {
        errors.add(FieldError.atParameter("status", "INVALID_VALUE", null));
      }
    }
    String type = params.get("type");
    if (type != null) {
      if (TYPES.contains(type)) {
        where.and("d.discrepancy_type = ?", type);
      } else {
        errors.add(FieldError.atParameter("type", "INVALID_VALUE", null));
      }
    }
    uuid(params, "warehouseId", "d.warehouse_id = ?", where, errors);
    uuid(params, "productId", "d.product_id = ?", where, errors);
    instant(params, "createdFrom", "d.created_at >= ?", where, errors);
    instant(params, "createdTo", "d.created_at < ?", where, errors);
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    CurrentUser caller = CurrentUsers.require();
    if (!caller.roles().contains(Role.OWNER)) {
      where.and(
          "(d.warehouse_id IS NULL OR d.warehouse_id IN (SELECT uw.warehouse_id FROM core.user_warehouses uw"
              + " WHERE uw.user_id = ?))",
          caller.id());
    }
    String fingerprint =
        "disc|"
            + params.getOrDefault("status", "")
            + params.getOrDefault("type", "")
            + params.getOrDefault("warehouseId", "")
            + params.getOrDefault("productId", "")
            + params.getOrDefault("createdFrom", "")
            + params.getOrDefault("createdTo", "");
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      where.and("d.id < ?", cursors.decode(cursor, fingerprint, 0).id());
    }
    List<UUID> ids =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT d.id FROM core.discrepancies d WHERE "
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
    return new Page<>(ids.stream().map(this::view).toList(), next);
  }

  @PreAuthorize("hasAuthority('discrepancies.read')")
  @Transactional(readOnly = true)
  public ObjectNode get(UUID id) {
    return view(id);
  }

  @PreAuthorize("hasAuthority('discrepancies.resolve')")
  @Transactional
  public ObjectNode resolve(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    record Current(String status, String type) {}
    Where where = new Where().and("d.id = ?", id);
    if (!caller.roles().contains(Role.OWNER)) {
      where.and(
          "(d.warehouse_id IS NULL OR d.warehouse_id IN (SELECT uw.warehouse_id FROM core.user_warehouses uw"
              + " WHERE uw.user_id = ?))",
          caller.id());
    }
    Current current =
        jdbc.sql(
                "SELECT d.status, d.discrepancy_type FROM core.discrepancies d WHERE "
                    + where.sql()
                    + " FOR UPDATE")
            .params(where.params())
            .query((rs, n) -> new Current(rs.getString(1), rs.getString(2)))
            .optional()
            .orElseThrow(ApiException::notFound);
    List<FieldError> errors = new ArrayList<>();
    String resolution = "";
    String note = "";
    if (!body.isObject()) {
      errors.add(FieldError.atPointer("", "INVALID_TYPE", "Send a JSON object."));
    } else {
      body.propertyNames().stream()
          .filter(n -> !n.equals("resolution") && !n.equals("note"))
          .forEach(n ->
              errors.add(
                  FieldError.atPointer("/" + n, "UNKNOWN_FIELD", "This field does not exist.")));
      JsonNode r = body.get("resolution");
      resolution = r != null && r.isString() ? r.asString() : "";
      if (!RESOLUTIONS.contains(resolution)) {
        errors.add(
            FieldError.atPointer(
                "/resolution", "INVALID_VALUE", "Use one of " + RESOLUTIONS + "."));
      }
      JsonNode n = body.get("note");
      note = n != null && n.isString() ? n.asString().trim() : "";
      if (note.length() < 3 || note.length() > 500) {
        errors.add(FieldError.atPointer("/note", "LENGTH", "Use 3 to 500 characters."));
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    if (current.status().equals("RESOLVED")) {
      throw new ApiException(ErrorCode.DISCREPANCY_ALREADY_RESOLVED);
    }
    jdbc.sql(
            "UPDATE core.discrepancies SET status = 'RESOLVED', resolution = :resolution, resolution_note = :note,"
                + " resolved_by = :actor, resolved_at = now(), updated_at = now(), updated_by = :actor,"
                + " version = version + 1 WHERE id = :id")
        .param("resolution", resolution)
        .param("note", note)
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "discrepancy.resolved",
        "discrepancy",
        id,
        Map.of("status", "OPEN"),
        Map.of("status", "RESOLVED", "resolution", resolution),
        note,
        null);
    return view(id);
  }

  private ObjectNode view(UUID id) {
    ObjectNode node = json.createObjectNode();
    boolean found =
        !jdbc.sql(
                "SELECT d.id, d.discrepancy_type, d.ref_type, d.ref_id, d.warehouse_id, w.name AS warehouse_name,"
                    + " d.product_id, p.sku, p.name AS product_name, d.qty_base, d.reason, d.status, d.resolution,"
                    + " d.resolution_note, d.resolved_by, u.display_name AS resolver, d.resolved_at, d.created_at,"
                    + " d.version FROM core.discrepancies d LEFT JOIN core.warehouses w ON w.id = d.warehouse_id"
                    + " LEFT JOIN core.products p ON p.id = d.product_id LEFT JOIN core.users u ON u.id = d.resolved_by"
                    + " WHERE d.id = :id")
            .param("id", id)
            .query((rs, n) -> {
              node.put("id", rs.getString("id"));
              node.put("type", rs.getString("discrepancy_type"));
              nullable(node, "refType", rs.getString("ref_type"));
              nullable(node, "refId", rs.getString("ref_id"));
              if (rs.getString("warehouse_id") == null) {
                node.putNull("warehouse");
              } else {
                ObjectNode w = node.putObject("warehouse");
                w.put("id", rs.getString("warehouse_id"));
                w.put("name", rs.getString("warehouse_name"));
              }
              if (rs.getString("product_id") == null) {
                node.putNull("product");
              } else {
                ObjectNode p = node.putObject("product");
                p.put("id", rs.getString("product_id"));
                p.put("sku", rs.getString("sku"));
                p.put("name", rs.getString("product_name"));
              }
              long qty = rs.getLong("qty_base");
              if (rs.wasNull()) {
                node.putNull("qtyBase");
              } else {
                node.put("qtyBase", qty);
              }
              node.put("reason", rs.getString("reason"));
              node.put("status", rs.getString("status"));
              nullable(node, "resolution", rs.getString("resolution"));
              nullable(node, "resolutionNote", rs.getString("resolution_note"));
              if (rs.getString("resolved_by") == null) {
                node.putNull("resolvedBy");
                node.putNull("resolvedAt");
              } else {
                ObjectNode by = node.putObject("resolvedBy");
                by.put("id", rs.getString("resolved_by"));
                by.put("name", rs.getString("resolver"));
                node.put(
                    "resolvedAt",
                    rs.getObject("resolved_at", OffsetDateTime.class).toInstant().toString());
              }
              node.put(
                  "createdAt",
                  rs.getObject("created_at", OffsetDateTime.class).toInstant().toString());
              node.put("version", rs.getLong("version"));
              return null;
            })
            .list()
            .isEmpty();
    if (!found) {
      throw ApiException.notFound();
    }
    return node;
  }

  private static void nullable(ObjectNode node, String name, String value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value);
    }
  }

  private static void uuid(
      Map<String, String> params,
      String name,
      String clause,
      Where where,
      List<FieldError> errors) {
    String raw = params.get(name);
    if (raw == null) {
      return;
    }
    try {
      where.and(clause, UUID.fromString(raw));
    } catch (IllegalArgumentException e) {
      errors.add(FieldError.atParameter(name, "INVALID_FORMAT", "Use an id."));
    }
  }

  private static void instant(
      Map<String, String> params,
      String name,
      String clause,
      Where where,
      List<FieldError> errors) {
    String raw = params.get(name);
    if (raw == null) {
      return;
    }
    try {
      where.and(clause, java.sql.Timestamp.from(Instant.parse(raw)));
    } catch (DateTimeParseException e) {
      errors.add(
          FieldError.atParameter(
              name, "INVALID_FORMAT", "Use a UTC time like 2026-12-01T00:00:00Z."));
    }
  }
}
