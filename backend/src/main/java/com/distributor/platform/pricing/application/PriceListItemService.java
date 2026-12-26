package com.distributor.platform.pricing.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.ResourceEngine;
import com.distributor.platform.common.crud.Row;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.util.ArrayList;
import java.util.HashSet;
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

/** Prices of a price list: paged read, bulk upsert (up to 500 per call) and single delete. */
@Service
public class PriceListItemService {

  private static final int MAX_ITEMS = 500;
  private static final Set<String> LIST_PARAMS = Set.of("productId", "q", "limit", "cursor");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;
  private final ResourceEngine engine;
  private final AuditWriter audit;

  public PriceListItemService(
      JdbcClient jdbc,
      JsonMapper json,
      KeysetCursor cursors,
      ResourceEngine engine,
      AuditWriter audit) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
    this.engine = engine;
    this.audit = audit;
  }

  @PreAuthorize("hasAuthority('" + Permissions.PRICING_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(UUID priceListId, Map<String, String> params) {
    requireList(priceListId, false);
    List<FieldError> unknown = new ArrayList<>();
    for (String name : params.keySet()) {
      if (!LIST_PARAMS.contains(name)) {
        unknown.add(FieldError.atParameter(name, "UNKNOWN_FIELD", "This filter does not exist."));
      }
    }
    if (!unknown.isEmpty()) {
      throw ApiException.validation(unknown.toArray(FieldError[]::new));
    }
    int limit = Limits.pageSize(parseLimit(params.get("limit")));
    Where where = new Where().and("i.price_list_id = ?", priceListId);
    String product = params.get("productId");
    if (product != null) {
      try {
        where.and("i.product_id = ?", UUID.fromString(product));
      } catch (IllegalArgumentException e) {
        throw ApiException.validation(FieldError.atParameter("productId", "INVALID_FORMAT", null));
      }
    }
    String q = params.get("q");
    if (q != null && !q.isBlank()) {
      String placeholder =
          where.param(
              "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
      where.and("(p.sku ILIKE " + placeholder + " OR p.name ILIKE " + placeholder + ")");
    }
    String fingerprint = "items|" + priceListId + "|" + product + "|" + q;
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position position = cursors.decode(cursor, fingerprint, 0);
      where.and("i.id > ?", position.id());
    }
    List<ObjectNode> rows =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT i.id, i.product_id, p.sku, p.name AS product_name, i.unit_id, u.unit_name,"
                        + " i.price_minor, i.version FROM core.price_list_items i"
                        + " JOIN core.products p ON p.id = i.product_id"
                        + " JOIN core.product_units u ON u.id = i.unit_id WHERE "
                        + where.sql()
                        + " ORDER BY i.id LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> {
                  ObjectNode node = json.createObjectNode();
                  node.put("id", rs.getString("id"));
                  node.put("productId", rs.getString("product_id"));
                  node.put("sku", rs.getString("sku"));
                  node.put("productName", rs.getString("product_name"));
                  node.put("unitId", rs.getString("unit_id"));
                  node.put("unitName", rs.getString("unit_name"));
                  node.put("priceMinor", rs.getLong("price_minor"));
                  node.put("version", rs.getLong("version"));
                  return node;
                })
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      UUID last = UUID.fromString(rows.get(rows.size() - 1).get("id").asString());
      next = cursors.encode(List.of(), last, fingerprint);
    }
    return new Page<>(rows, next);
  }

  @PreAuthorize("hasAuthority('" + Permissions.PRICING_MANAGE + "')")
  @Transactional
  public Row upsert(UUID priceListId, @Nullable String ifMatch, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    long version = requireList(priceListId, true);
    if (ifMatch != null) {
      ETags.requireMatch(ifMatch, version);
    }
    JsonNode items = body.path("items");
    if (!body.isObject() || !items.isArray() || items.isEmpty()) {
      throw ApiException.validation(FieldError.atPointer("/items", "REQUIRED", null));
    }
    if (items.size() > MAX_ITEMS) {
      throw ApiException.validation(
          FieldError.atPointer("/items", "MAX_LENGTH", "At most 500 prices per call."));
    }
    List<FieldError> errors = new ArrayList<>();
    List<UUID> products = new ArrayList<>();
    List<UUID> units = new ArrayList<>();
    List<Long> prices = new ArrayList<>();
    Set<String> seen = new HashSet<>();
    for (int i = 0; i < items.size(); i++) {
      JsonNode item = items.get(i);
      String at = "/items/" + i;
      UUID product = uuid(item.path("productId"), at + "/productId", errors);
      UUID unit = uuid(item.path("unitId"), at + "/unitId", errors);
      JsonNode price = item.path("priceMinor");
      if (!price.isIntegralNumber() || price.asLong() < 0) {
        errors.add(
            FieldError.atPointer(
                at + "/priceMinor", price.isMissingNode() ? "REQUIRED" : "MIN_VALUE", null));
      }
      item.propertyNames()
          .forEach(name -> {
            if (!Set.of("productId", "unitId", "priceMinor").contains(name)) {
              errors.add(FieldError.atPointer(at + "/" + name, "UNKNOWN_PROPERTY", null));
            }
          });
      if (product != null && unit != null && price.isIntegralNumber()) {
        if (!seen.add(product + "|" + unit)) {
          errors.add(
              FieldError.atPointer(
                  at, "CONFLICT_DUPLICATE", "The same product and unit appear twice."));
        }
        products.add(product);
        units.add(unit);
        prices.add(price.asLong());
      }
    }
    if (errors.isEmpty()) {
      checkReferences(products, units, errors);
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    UUID tenant = TenantContext.requireTenantId();
    for (int i = 0; i < products.size(); i++) {
      jdbc.sql(
              "INSERT INTO core.price_list_items (id, tenant_id, price_list_id, product_id, unit_id, price_minor,"
                  + " created_by, updated_by) VALUES (:id, :tenant, :list, :product, :unit, :price, :actor, :actor)"
                  + " ON CONFLICT ON CONSTRAINT uq_price_list_items DO UPDATE SET price_minor = EXCLUDED.price_minor,"
                  + " updated_at = now(), updated_by = EXCLUDED.updated_by, version = core.price_list_items.version + 1"
                  + " WHERE core.price_list_items.price_minor <> EXCLUDED.price_minor")
          .param("id", Ids.newId())
          .param("tenant", tenant)
          .param("list", priceListId)
          .param("product", products.get(i))
          .param("unit", units.get(i))
          .param("price", prices.get(i))
          .param("actor", caller.id())
          .update();
    }
    jdbc.sql(
            "UPDATE core.price_lists SET updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", priceListId)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "price_list.items_upserted",
        "price_list",
        priceListId,
        null,
        Map.of("count", products.size()),
        null,
        null);
    return engine.toRow(
        PriceListService.SPEC,
        engine.find(
            PriceListService.SPEC,
            com.distributor.platform.common.crud.ResourceHooks.NONE,
            priceListId,
            caller,
            null,
            false));
  }

  @PreAuthorize("hasAuthority('" + Permissions.PRICING_MANAGE + "')")
  @Transactional
  public void delete(UUID priceListId, UUID itemId) {
    CurrentUser caller = CurrentUsers.require();
    requireList(priceListId, true);
    int removed =
        jdbc.sql("DELETE FROM core.price_list_items WHERE id = :id AND price_list_id = :list")
            .param("id", itemId)
            .param("list", priceListId)
            .update();
    if (removed == 0) {
      throw ApiException.notFound();
    }
    jdbc.sql(
            "UPDATE core.price_lists SET updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", priceListId)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "price_list.item_removed",
        "price_list",
        priceListId,
        Map.of("itemId", itemId.toString()),
        null,
        null,
        null);
  }

  /**
   * Returns the list version; 404 if missing, RESOURCE_ARCHIVED when writing to an archived one.
   */
  private long requireList(UUID id, boolean forWrite) {
    record Header(long version, String status) {}
    List<Header> found =
        jdbc.sql(
                "SELECT version, status FROM core.price_lists WHERE id = :id"
                    + (forWrite ? " FOR UPDATE" : ""))
            .param("id", id)
            .query((rs, n) -> new Header(rs.getLong("version"), rs.getString("status")))
            .list();
    if (found.isEmpty()) {
      throw ApiException.notFound();
    }
    if (forWrite && "ARCHIVED".equals(found.get(0).status())) {
      throw new ApiException(ErrorCode.RESOURCE_ARCHIVED);
    }
    return found.get(0).version();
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

  private void checkReferences(List<UUID> products, List<UUID> units, List<FieldError> errors) {
    List<UUID> distinctProducts = products.stream().distinct().toList();
    Set<UUID> activeProducts =
        new HashSet<>(
            jdbc.sql("SELECT id FROM core.products WHERE id = ANY (:ids) AND status = 'ACTIVE'")
                .param("ids", distinctProducts.toArray(UUID[]::new))
                .query(UUID.class)
                .list());
    Set<String> activeUnits =
        new HashSet<>(
            jdbc.sql(
                    "SELECT product_id || '|' || id FROM core.product_units WHERE product_id = ANY (:ids) AND status = 'ACTIVE'")
                .param("ids", distinctProducts.toArray(UUID[]::new))
                .query(String.class)
                .list());
    for (int i = 0; i < products.size(); i++) {
      if (!activeProducts.contains(products.get(i))) {
        errors.add(FieldError.atPointer("/items/" + i + "/productId", "INVALID_REFERENCE", null));
      } else if (!activeUnits.contains(products.get(i) + "|" + units.get(i))) {
        errors.add(FieldError.atPointer("/items/" + i + "/unitId", "INVALID_REFERENCE", null));
      }
    }
  }

  private static @Nullable Integer parseLimit(@Nullable String raw) {
    if (raw == null) {
      return null;
    }
    try {
      return Integer.valueOf(raw);
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
  }
}
