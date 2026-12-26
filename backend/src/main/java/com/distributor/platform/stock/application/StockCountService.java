package com.distributor.platform.stock.application;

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
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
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

/** Cycle counts: DRAFT, SUBMITTED (variances become adjustment requests), CLOSED (D30). */
@Service
public class StockCountService {

  private static final Set<String> LIST_PARAMS = Set.of("status", "warehouseId", "limit", "cursor");

  private record Header(String status, UUID warehouse) {}

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final StockService stock;
  private final AuditWriter audit;
  private final KeysetCursor cursors;

  public StockCountService(
      JdbcClient jdbc,
      JsonMapper json,
      StockService stock,
      AuditWriter audit,
      KeysetCursor cursors) {
    this.jdbc = jdbc;
    this.json = json;
    this.stock = stock;
    this.audit = audit;
    this.cursors = cursors;
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_ADJUST_REQUEST + "')")
  @Transactional
  public ObjectNode create(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    List<FieldError> errors = new ArrayList<>();
    body.propertyNames()
        .forEach(n -> {
          if (!List.of("warehouseId", "note").contains(n)) {
            errors.add(FieldError.atPointer("/" + n, "UNKNOWN_PROPERTY", null));
          }
        });
    UUID warehouse = null;
    try {
      warehouse = UUID.fromString(body.path("warehouseId").asString(""));
    } catch (IllegalArgumentException e) {
      errors.add(
          FieldError.atPointer(
              "/warehouseId", body.has("warehouseId") ? "INVALID_FORMAT" : "REQUIRED", null));
    }
    String note = body.path("note").isString() ? body.path("note").asString() : null;
    if (note != null && note.length() > 500) {
      errors.add(FieldError.atPointer("/note", "MAX_LENGTH", null));
    }
    if (errors.isEmpty() && warehouse != null) {
      boolean ok =
          jdbc.sql(
                  "SELECT EXISTS (SELECT 1 FROM core.warehouses WHERE id = :id AND status = 'ACTIVE')")
              .param("id", warehouse)
              .query(Boolean.class)
              .single();
      if (!ok) {
        errors.add(FieldError.atPointer("/warehouseId", "INVALID_REFERENCE", null));
      }
    }
    if (!errors.isEmpty() || warehouse == null) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    long number =
        jdbc.sql("SELECT core.next_document_number('STOCK_COUNT', '')").query(Long.class).single();
    UUID id = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.stock_counts (id, tenant_id, count_no, warehouse_id, counted_by, note, created_by, updated_by)"
                + " VALUES (:id, :t, :no, :w, :actor, :note, :actor, :actor)")
        .param("id", id)
        .param("t", TenantContext.requireTenantId())
        .param("no", String.format("SC-%06d", number))
        .param("w", warehouse)
        .param("actor", caller.id())
        .param("note", note)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "stock_count.created",
        "stock_count",
        id,
        null,
        Map.of("warehouseId", warehouse.toString()),
        null,
        null);
    return load(id);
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
      if (!Set.of("DRAFT", "SUBMITTED", "CLOSED").contains(status)) {
        throw ApiException.validation(FieldError.atParameter("status", "INVALID_VALUE", null));
      }
      where.and("status = ?", status);
    }
    String warehouse = params.get("warehouseId");
    if (warehouse != null) {
      try {
        where.and("warehouse_id = ?", UUID.fromString(warehouse));
      } catch (IllegalArgumentException e) {
        throw ApiException.validation(
            FieldError.atParameter("warehouseId", "INVALID_FORMAT", null));
      }
    }
    String fingerprint = "counts|" + status + warehouse;
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      where.and("id < ?", cursors.decode(cursor, fingerprint, 0).id());
    }
    List<UUID> ids =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT id FROM core.stock_counts WHERE "
                        + where.sql()
                        + " ORDER BY id DESC LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> UUID.fromString(rs.getString(1)))
                .list());
    String next = null;
    if (ids.size() > limit) {
      ids.subList(limit, ids.size()).clear();
      next = cursors.encode(List.of(), ids.get(ids.size() - 1), fingerprint);
    }
    return new Page<>(ids.stream().map(this::load).toList(), next);
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode get(UUID id) {
    return load(id);
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_ADJUST_REQUEST + "')")
  @Transactional
  public ObjectNode replaceLines(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Header header = lock(id);
    if (!header.status().equals("DRAFT")) {
      throw new ApiException(ErrorCode.STOCK_COUNT_INVALID_TRANSITION);
    }
    JsonNode lines = body.path("lines");
    if (!lines.isArray()) {
      throw ApiException.validation(FieldError.atPointer("/lines", "REQUIRED", null));
    }
    if (lines.size() > 2000) {
      throw ApiException.validation(FieldError.atPointer("/lines", "MAX_LENGTH", null));
    }
    List<FieldError> errors = new ArrayList<>();
    Set<UUID> seen = new HashSet<>();
    List<UUID> products = new ArrayList<>();
    List<Long> counted = new ArrayList<>();
    for (int i = 0; i < lines.size(); i++) {
      JsonNode line = lines.get(i);
      UUID product = null;
      try {
        product = UUID.fromString(line.path("productId").asString(""));
      } catch (IllegalArgumentException e) {
        errors.add(FieldError.atPointer("/lines/" + i + "/productId", "INVALID_FORMAT", null));
      }
      JsonNode qty = line.path("countedBase");
      if (!qty.isIntegralNumber() || qty.asLong() < 0) {
        errors.add(
            FieldError.atPointer("/lines/" + i + "/countedBase", "MIN_VALUE", "Use zero or more."));
      }
      if (product != null) {
        if (!seen.add(product)) {
          errors.add(
              FieldError.atPointer(
                  "/lines/" + i + "/productId",
                  "CONFLICT_DUPLICATE",
                  "The product is counted twice."));
        }
        products.add(product);
        counted.add(qty.asLong());
      }
    }
    if (errors.isEmpty() && !products.isEmpty()) {
      Set<UUID> known =
          new HashSet<>(
              jdbc.sql("SELECT id FROM core.products WHERE id = ANY (:ids)")
                  .param("ids", products.toArray(UUID[]::new))
                  .query((rs, n) -> UUID.fromString(rs.getString(1)))
                  .list());
      for (int i = 0; i < products.size(); i++) {
        if (!known.contains(products.get(i))) {
          errors.add(FieldError.atPointer("/lines/" + i + "/productId", "INVALID_REFERENCE", null));
        }
      }
    }
    if (!errors.isEmpty()) {
      throw new ApiException(ErrorCode.STOCK_COUNT_INVALID, null, Map.of(), errors, null);
    }
    Map<UUID, long[]> balances = stock.balances(header.warehouse(), products, false);
    jdbc.sql("DELETE FROM core.stock_count_lines WHERE stock_count_id = :id")
        .param("id", id)
        .update();
    UUID tenant = TenantContext.requireTenantId();
    for (int i = 0; i < products.size(); i++) {
      long[] balance = java.util.Objects.requireNonNull(balances.get(products.get(i)));
      jdbc.sql(
              "INSERT INTO core.stock_count_lines (id, tenant_id, stock_count_id, product_id, system_qty, counted_qty,"
                  + " counted_at, created_by, updated_by) VALUES (:id, :t, :count, :p, :system, :counted, now(), :actor, :actor)")
          .param("id", Ids.newId())
          .param("t", tenant)
          .param("count", id)
          .param("p", products.get(i))
          .param("system", balance[0])
          .param("counted", counted.get(i))
          .param("actor", caller.id())
          .update();
    }
    jdbc.sql(
            "UPDATE core.stock_counts SET updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    return load(id);
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_ADJUST_REQUEST + "')")
  @Transactional
  public ObjectNode submit(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    Header header = lock(id);
    if (header.status().equals("SUBMITTED") || header.status().equals("CLOSED")) {
      return load(id);
    }
    record Line(UUID id, UUID product, long counted) {}
    List<Line> lines =
        jdbc.sql(
                "SELECT id, product_id, counted_qty FROM core.stock_count_lines WHERE stock_count_id = :id AND counted_qty IS NOT NULL ORDER BY product_id")
            .param("id", id)
            .query((rs, n) ->
                new Line(
                    UUID.fromString(rs.getString(1)),
                    UUID.fromString(rs.getString(2)),
                    rs.getLong(3)))
            .list();
    if (lines.isEmpty()) {
      throw new ApiException(
          ErrorCode.STOCK_COUNT_INVALID, "Count at least one product before submitting.");
    }
    Map<UUID, long[]> balances =
        stock.balances(header.warehouse(), lines.stream().map(Line::product).toList(), true);
    UUID tenant = TenantContext.requireTenantId();
    int variances = 0;
    for (Line line : lines) {
      long system = java.util.Objects.requireNonNull(balances.get(line.product()))[0];
      jdbc.sql(
              "UPDATE core.stock_count_lines SET system_qty = :system, updated_at = now(), version = version + 1 WHERE id = :id")
          .param("system", system)
          .param("id", line.id())
          .update();
      if (line.counted() != system) {
        variances++;
        jdbc.sql(
                "INSERT INTO core.stock_adjustment_requests (id, tenant_id, warehouse_id, product_id, direction, qty_base,"
                    + " reason, system_qty, counted_qty, stock_count_line_id, requested_by, created_by, updated_by)"
                    + " VALUES (:id, :t, :w, :p, :dir, :qty, 'CYCLE_COUNT', :system, :counted, :line, :actor, :actor, :actor)")
            .param("id", Ids.newId())
            .param("t", tenant)
            .param("w", header.warehouse())
            .param("p", line.product())
            .param("dir", line.counted() > system ? "IN" : "OUT")
            .param("qty", Math.abs(line.counted() - system))
            .param("system", system)
            .param("counted", line.counted())
            .param("line", line.id())
            .param("actor", caller.id())
            .update();
      }
    }
    String status = variances == 0 ? "CLOSED" : "SUBMITTED";
    jdbc.sql(
            "UPDATE core.stock_counts SET status = :status, submitted_at = now(), closed_at = "
                + (variances == 0 ? "now()" : "NULL")
                + ", updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("status", status)
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "stock_count.submitted",
        "stock_count",
        id,
        null,
        Map.of("variances", variances),
        null,
        null);
    return load(id);
  }

  private Header lock(UUID id) {
    return jdbc.sql("SELECT status, warehouse_id FROM core.stock_counts WHERE id = :id FOR UPDATE")
        .param("id", id)
        .query((rs, n) -> new Header(rs.getString(1), UUID.fromString(rs.getString(2))))
        .optional()
        .orElseThrow(ApiException::notFound);
  }

  private ObjectNode load(UUID id) {
    ObjectNode node =
        jdbc.sql(
                "SELECT id, count_no, warehouse_id, status, note, submitted_at, closed_at, counted_by, created_at, version FROM core.stock_counts WHERE id = :id")
            .param("id", id)
            .query((rs, n) -> {
              ObjectNode out = json.createObjectNode();
              out.put("id", rs.getString("id"));
              out.put("countNo", rs.getString("count_no"));
              out.put("warehouseId", rs.getString("warehouse_id"));
              out.put("status", rs.getString("status"));
              StockQueryService.putNullable(out, "note", rs.getString("note"));
              OffsetDateTime submitted = rs.getObject("submitted_at", OffsetDateTime.class);
              StockQueryService.putNullable(
                  out, "submittedAt", submitted == null ? null : submitted.toInstant().toString());
              OffsetDateTime closed = rs.getObject("closed_at", OffsetDateTime.class);
              StockQueryService.putNullable(
                  out, "closedAt", closed == null ? null : closed.toInstant().toString());
              out.put("countedBy", rs.getString("counted_by"));
              out.put(
                  "createdAt",
                  rs.getObject("created_at", OffsetDateTime.class).toInstant().toString());
              out.put("version", rs.getLong("version"));
              return out;
            })
            .optional()
            .orElseThrow(ApiException::notFound);
    boolean showSystem = !node.get("status").asString().equals("DRAFT");
    var lines = node.putArray("lines");
    jdbc.sql(
            "SELECT product_id, system_qty, counted_qty FROM core.stock_count_lines WHERE stock_count_id = :id ORDER BY product_id")
        .param("id", id)
        .query((rs, n) -> {
          ObjectNode line = lines.addObject();
          line.put("productId", rs.getString(1));
          long counted = rs.getLong(3);
          boolean hasCounted = !rs.wasNull();
          if (hasCounted) {
            line.put("countedBase", counted);
          } else {
            line.putNull("countedBase");
          }
          if (showSystem) {
            line.put("systemQty", rs.getLong(2));
            if (hasCounted) {
              line.put("varianceBase", counted - rs.getLong(2));
            } else {
              line.putNull("varianceBase");
            }
          } else {
            line.putNull("systemQty");
            line.putNull("varianceBase");
          }
          return null;
        })
        .list();
    return node;
  }
}
