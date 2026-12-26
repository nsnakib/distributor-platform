package com.distributor.platform.stock.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import java.time.Clock;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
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

/** Goods receipts: one RECEIPT movement per line, sharing a receipt id. */
@Service
public class ReceiptService {

  private record Unit(long factor) {}

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final StockService stock;
  private final AuditWriter audit;
  private final Clock clock;

  public ReceiptService(
      JdbcClient jdbc, JsonMapper json, StockService stock, AuditWriter audit, Clock clock) {
    this.clock = clock;
    this.jdbc = jdbc;
    this.json = json;
    this.stock = stock;
    this.audit = audit;
  }

  @PreAuthorize("hasAuthority('" + Permissions.STOCK_RECEIVE + "')")
  @Transactional
  public ObjectNode create(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    List<FieldError> errors = new ArrayList<>();
    UUID warehouse = uuid(body.path("warehouseId"), "/warehouseId", errors);
    String supplierRef =
        body.path("supplierRef").isString() ? body.path("supplierRef").asString() : null;
    if (supplierRef != null && supplierRef.length() > 100) {
      errors.add(FieldError.atPointer("/supplierRef", "MAX_LENGTH", null));
    }
    Instant receivedAt = clock.instant();
    if (body.hasNonNull("receivedAt")) {
      try {
        receivedAt = Instant.parse(body.get("receivedAt").asString());
      } catch (DateTimeParseException e) {
        errors.add(
            FieldError.atPointer(
                "/receivedAt", "INVALID_FORMAT", "Use a UTC time like 2026-12-15T09:30:00Z."));
      }
    }
    JsonNode lines = body.path("lines");
    if (!lines.isArray() || lines.isEmpty()) {
      errors.add(FieldError.atPointer("/lines", "REQUIRED", null));
    } else if (lines.size() > 200) {
      errors.add(FieldError.atPointer("/lines", "MAX_LENGTH", null));
    }
    body.propertyNames()
        .forEach(name -> {
          if (!List.of("warehouseId", "supplierRef", "receivedAt", "lines").contains(name)) {
            errors.add(FieldError.atPointer("/" + name, "UNKNOWN_PROPERTY", null));
          }
        });
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    if (warehouse == null) {
      throw new IllegalStateException();
    }
    boolean active =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.warehouses WHERE id = :id AND status = 'ACTIVE')")
            .param("id", warehouse)
            .query(Boolean.class)
            .single();
    if (!active) {
      throw ApiException.validation(
          FieldError.atPointer("/warehouseId", "INVALID_REFERENCE", null));
    }
    UUID receiptId = Ids.newId();
    StockService.Ref ref = new StockService.Ref("RECEIPT", receiptId);
    AuditWriter.Actor actor = AuditWriter.Actor.user(caller.id());
    ArrayNode out = json.createArrayNode();
    for (int i = 0; i < lines.size(); i++) {
      JsonNode line = lines.get(i);
      UUID product = uuid(line.path("productId"), "/lines/" + i + "/productId", errors);
      UUID unit = uuid(line.path("unitId"), "/lines/" + i + "/unitId", errors);
      JsonNode qty = line.path("quantity");
      if (!qty.isIntegralNumber() || qty.asLong() <= 0) {
        errors.add(
            FieldError.atPointer(
                "/lines/" + i + "/quantity", "MIN_VALUE", "Quantity must be at least 1."));
      }
      if (product == null || unit == null || !errors.isEmpty()) {
        continue;
      }
      Unit found =
          jdbc.sql(
                  "SELECT u.factor_to_base FROM core.product_units u JOIN core.products p ON p.id = u.product_id"
                      + " WHERE u.id = :unit AND u.product_id = :product AND u.status = 'ACTIVE' AND p.status = 'ACTIVE'")
              .param("unit", unit)
              .param("product", product)
              .query((rs, n) -> new Unit(rs.getLong(1)))
              .optional()
              .orElse(null);
      if (found == null) {
        errors.add(
            FieldError.atPointer(
                "/lines/" + i + "/unitId",
                "INVALID_REFERENCE",
                "The product or unit does not exist."));
        continue;
      }
      long base = Math.multiplyExact(qty.asLong(), found.factor());
      stock.receive(warehouse, product, base, ref, supplierRef, actor, receivedAt);
      ObjectNode node = out.addObject();
      node.put("productId", product.toString());
      node.put("unitId", unit.toString());
      node.put("quantity", qty.asLong());
      node.put("quantityBase", base);
    }
    if (!errors.isEmpty()) {
      throw new ApiException(ErrorCode.RECEIPT_INVALID, null, Map.of(), errors, null);
    }
    audit.record(
        actor,
        "stock.received",
        "receipt",
        receiptId,
        null,
        Map.of("warehouseId", warehouse.toString(), "lines", lines.size()),
        null,
        null);
    ObjectNode result = json.createObjectNode();
    result.put("receiptId", receiptId.toString());
    result.put("warehouseId", warehouse.toString());
    if (supplierRef == null) {
      result.putNull("supplierRef");
    } else {
      result.put("supplierRef", supplierRef);
    }
    result.put("receivedAt", receivedAt.toString());
    result.set("lines", out);
    return result;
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
