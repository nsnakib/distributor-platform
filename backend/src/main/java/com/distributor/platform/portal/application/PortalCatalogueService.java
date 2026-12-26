package com.distributor.platform.portal.application;

import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.orders.application.OrderPricePreview;
import java.sql.Date;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * What a retailer can order (BE-8.02): active products that have a price on the retailer's price
 * list, the active schemes, and a stock hint that never reveals quantities (IN_STOCK, LOW, OUT).
 * Prices and schemes come from the same tables and rules the order pricer uses.
 */
@Service
public class PortalCatalogueService {

  /** At or below this many base units the hint reads LOW (as the dashboard's low-stock list). */
  static final long LOW_STOCK_BASE = 10;

  private static final Set<String> PARAMS = Set.of("categoryId", "q", "barcode", "limit", "cursor");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;
  private final OrderPricePreview pricing;
  private final Clock clock;

  public PortalCatalogueService(
      JdbcClient jdbc,
      JsonMapper json,
      KeysetCursor cursors,
      OrderPricePreview pricing,
      Clock clock) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
    this.pricing = pricing;
    this.clock = clock;
  }

  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_CATALOGUE_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> catalogue(Map<String, String> params) {
    UUID retailerId = Portal.retailerId();
    Portal.allowOnly(params, PARAMS);
    int limit = Portal.limit(params);
    UUID category = Portal.uuidParam(params, "categoryId");
    String q = params.get("q");
    String barcode = params.get("barcode");
    UUID priceList = pricing.priceListFor(retailerId);
    UUID warehouse = warehouseOf(retailerId);

    Where where =
        new Where()
            .and("p.status = 'ACTIVE'")
            .and("c.status = 'ACTIVE'")
            .and(
                "EXISTS (SELECT 1 FROM core.price_list_items i JOIN core.product_units u ON u.id = i.unit_id"
                    + " AND u.status = 'ACTIVE' WHERE i.price_list_id = ? AND i.product_id = p.id)",
                priceList);
    if (category != null) {
      String id = where.param(category);
      where.and(
          "(p.category_id = "
              + id
              + " OR p.category_id IN (SELECT x.id FROM core.categories x WHERE x.parent_id = "
              + id
              + "))");
    }
    if (q != null && !q.isBlank()) {
      String like =
          "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
      where.and("(p.name ILIKE ? OR p.sku ILIKE ?)".replace("?", where.param(like)));
    }
    if (barcode != null && !barcode.isBlank()) {
      String code = where.param(barcode.trim());
      where.and(
          "(p.barcode = "
              + code
              + " OR EXISTS (SELECT 1 FROM core.product_units bu WHERE bu.product_id = p.id AND bu.barcode = "
              + code
              + "))");
    }
    String fingerprint = "portal-catalogue|" + category + "|" + q + "|" + barcode;
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position at = cursors.decode(cursor, fingerprint, 1);
      where.and(
          "(p.name, p.id) > (" + where.param(at.keys().get(0)) + ", " + where.param(at.id()) + ")");
    }
    record Product(
        UUID id,
        String sku,
        String name,
        @Nullable String barcode,
        UUID categoryId,
        String categoryName,
        String baseUnit) {}
    List<Product> products =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT p.id, p.sku, p.name, p.barcode, p.category_id, c.name AS category_name, p.base_unit"
                        + " FROM core.products p JOIN core.categories c ON c.id = p.category_id WHERE "
                        + where.sql()
                        + " ORDER BY p.name, p.id LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) ->
                    new Product(
                        UUID.fromString(rs.getString("id")),
                        rs.getString("sku"),
                        rs.getString("name"),
                        rs.getString("barcode"),
                        UUID.fromString(rs.getString("category_id")),
                        rs.getString("category_name"),
                        rs.getString("base_unit")))
                .list());
    String next = null;
    if (products.size() > limit) {
      products.subList(limit, products.size()).clear();
      Product last = products.get(products.size() - 1);
      next = cursors.encode(List.of(last.name()), last.id(), fingerprint);
    }
    if (products.isEmpty()) {
      return new Page<>(List.of(), next);
    }
    UUID[] productIds = products.stream().map(Product::id).toArray(UUID[]::new);
    UUID[] categoryIds = products.stream().map(Product::categoryId).distinct().toArray(UUID[]::new);
    String currency =
        jdbc.sql("SELECT currency FROM core.price_lists WHERE id = :id")
            .param("id", priceList)
            .query((rs, n) -> rs.getString(1).trim())
            .single();

    Map<UUID, ArrayNode> units = new HashMap<>();
    jdbc.sql(
            "SELECT u.id, u.product_id, u.unit_name, u.factor_to_base, u.is_base, i.price_minor FROM core.product_units u"
                + " LEFT JOIN core.price_list_items i ON i.unit_id = u.id AND i.price_list_id = :list"
                + " WHERE u.product_id = ANY (:products) AND u.status = 'ACTIVE' ORDER BY u.factor_to_base, u.id")
        .param("list", priceList)
        .param("products", productIds)
        .query((rs, n) -> {
          ObjectNode unit = json.createObjectNode();
          unit.put("id", rs.getString("id"));
          unit.put("unitName", rs.getString("unit_name"));
          unit.put("factorToBase", rs.getLong("factor_to_base"));
          unit.put("isBase", rs.getBoolean("is_base"));
          long price = rs.getLong("price_minor");
          if (rs.wasNull()) {
            unit.putNull("price");
          } else {
            unit.set("price", money(price, currency));
          }
          units
              .computeIfAbsent(
                  UUID.fromString(rs.getString("product_id")), k -> json.createArrayNode())
              .add(unit);
          return null;
        })
        .list();

    Map<UUID, Long> available = new HashMap<>();
    jdbc.sql(
            "SELECT product_id, available FROM core.stock_balances WHERE warehouse_id = :w AND product_id = ANY (:products)")
        .param("w", warehouse)
        .param("products", productIds)
        .query((rs, n) -> {
          available.put(UUID.fromString(rs.getString(1)), rs.getLong(2));
          return null;
        })
        .list();

    List<Rule> rules = rules(priceList, productIds, categoryIds, currency);
    List<ObjectNode> items = new ArrayList<>();
    for (Product product : products) {
      ObjectNode node = json.createObjectNode();
      node.put("id", product.id().toString());
      node.put("sku", product.sku());
      node.put("name", product.name());
      if (product.barcode() == null) {
        node.putNull("barcode");
      } else {
        node.put("barcode", product.barcode());
      }
      node.put("categoryId", product.categoryId().toString());
      node.put("categoryName", product.categoryName());
      node.put("baseUnit", product.baseUnit());
      node.put("availability", hint(available.getOrDefault(product.id(), 0L)));
      ArrayNode productUnits = units.get(product.id());
      node.set("units", productUnits == null ? json.createArrayNode() : productUnits);
      ArrayNode schemes = node.putArray("schemes");
      for (Rule rule : rules) {
        if (product.id().equals(rule.productId())
            || product.categoryId().equals(rule.categoryId())) {
          schemes.add(rule.node());
        }
      }
      items.add(node);
    }
    return new Page<>(items, next);
  }

  /** The category tree (two levels) of active categories. */
  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_CATALOGUE_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode categories() {
    Portal.retailerId();
    Map<UUID, ObjectNode> roots = new LinkedHashMap<>();
    List<ObjectNode> children = new ArrayList<>();
    Map<ObjectNode, UUID> parentOf = new HashMap<>();
    jdbc.sql(
            "SELECT id, code, name, level, parent_id FROM core.categories WHERE status = 'ACTIVE'"
                + " ORDER BY level, sort_order, name, id")
        .query((rs, n) -> {
          ObjectNode node = json.createObjectNode();
          UUID id = UUID.fromString(rs.getString("id"));
          node.put("id", id.toString());
          node.put("code", rs.getString("code"));
          node.put("name", rs.getString("name"));
          node.putArray("children");
          if (rs.getInt("level") == 1) {
            roots.put(id, node);
          } else {
            children.add(node);
            parentOf.put(node, UUID.fromString(rs.getString("parent_id")));
          }
          return null;
        })
        .list();
    for (ObjectNode child : children) {
      ObjectNode parent = roots.get(parentOf.get(child));
      if (parent != null) {
        ((ArrayNode) parent.get("children")).add(child);
      }
    }
    ObjectNode out = json.createObjectNode();
    ArrayNode items = out.putArray("items");
    roots.values().forEach(items::add);
    return out;
  }

  private record Rule(@Nullable UUID productId, @Nullable UUID categoryId, ObjectNode node) {}

  private List<Rule> rules(UUID priceList, UUID[] products, UUID[] categories, String currency) {
    Date today = Date.valueOf(LocalDate.now(clock));
    return jdbc.sql(
            "SELECT id, name, rule_type, product_id, category_id, percent_bp, flat_amount_minor, buy_qty_base,"
                + " free_qty_base, min_qty_base, valid_to FROM core.discount_rules WHERE status = 'ACTIVE'"
                + " AND valid_from <= :day AND (valid_to IS NULL OR valid_to >= :day)"
                + " AND (price_list_id IS NULL OR price_list_id = :list)"
                + " AND (product_id = ANY (:products) OR category_id = ANY (:categories)) ORDER BY priority, id")
        .param("day", today)
        .param("list", priceList)
        .param("products", products)
        .param("categories", categories)
        .query((rs, n) -> {
          ObjectNode node = json.createObjectNode();
          node.put("id", rs.getString("id"));
          node.put("name", rs.getString("name"));
          node.put("type", rs.getString("rule_type"));
          long percent = rs.getLong("percent_bp");
          if (rs.wasNull()) {
            node.putNull("percentBps");
          } else {
            node.put("percentBps", percent);
          }
          long flat = rs.getLong("flat_amount_minor");
          if (rs.wasNull()) {
            node.putNull("flatAmountPerUnit");
          } else {
            node.set("flatAmountPerUnit", money(flat, currency));
          }
          long buy = rs.getLong("buy_qty_base");
          if (rs.wasNull()) {
            node.putNull("buyQtyBase");
            node.putNull("freeQtyBase");
          } else {
            node.put("buyQtyBase", buy);
            node.put("freeQtyBase", rs.getLong("free_qty_base"));
          }
          node.put("minQtyBase", rs.getLong("min_qty_base"));
          Date to = rs.getDate("valid_to");
          if (to == null) {
            node.putNull("validTo");
          } else {
            node.put("validTo", to.toLocalDate().toString());
          }
          return new Rule(
              rs.getString("product_id") == null
                  ? null
                  : UUID.fromString(rs.getString("product_id")),
              rs.getString("category_id") == null
                  ? null
                  : UUID.fromString(rs.getString("category_id")),
              node);
        })
        .list();
  }

  private UUID warehouseOf(UUID retailerId) {
    return jdbc.sql(
            "SELECT ro.warehouse_id FROM core.retailers r JOIN core.routes ro ON ro.id = r.route_id WHERE r.id = :id")
        .param("id", retailerId)
        .query((rs, n) -> UUID.fromString(rs.getString(1)))
        .optional()
        .orElseThrow(ApiException::notFound);
  }

  /** IN_STOCK, LOW or OUT; never the quantity. */
  static String hint(long availableBase) {
    if (availableBase <= 0) {
      return "OUT";
    }
    return availableBase <= LOW_STOCK_BASE ? "LOW" : "IN_STOCK";
  }

  private ObjectNode money(long amountMinor, String currency) {
    ObjectNode node = json.createObjectNode();
    node.put("amountMinor", amountMinor);
    node.put("currency", currency);
    return node;
  }

  /** Used by the cart: availability hint per product in the retailer's warehouse. */
  Map<UUID, String> hints(UUID retailerId, List<UUID> productIds) {
    Map<UUID, String> out = new HashMap<>();
    if (productIds.isEmpty()) {
      return out;
    }
    UUID warehouse = warehouseOf(retailerId);
    jdbc.sql(
            "SELECT product_id, available FROM core.stock_balances WHERE warehouse_id = :w AND product_id = ANY (:p)")
        .param("w", warehouse)
        .param("p", productIds.toArray(UUID[]::new))
        .query((rs, n) -> {
          out.put(UUID.fromString(rs.getString(1)), hint(rs.getLong(2)));
          return null;
        })
        .list();
    for (UUID id : productIds) {
      out.putIfAbsent(id, "OUT");
    }
    return out;
  }
}
