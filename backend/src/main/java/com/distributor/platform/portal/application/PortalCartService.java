package com.distributor.platform.portal.application;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.orders.application.OrderPricePreview;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * The server-side cart (BE-8.03): one ACTIVE cart per retailer user, priced like an order. The
 * cart's version moves on every change; replacing it needs the version the client last saw
 * (If-Match) and checkout names the version it is buying.
 */
@Service
public class PortalCartService {

  private static final int MAX_ITEMS = 200;
  private static final long MAX_QUANTITY = 1_000_000;

  private final JdbcClient jdbc;
  private final OrderPricePreview pricing;
  private final PortalCatalogueService catalogue;

  public PortalCartService(
      JdbcClient jdbc, OrderPricePreview pricing, PortalCatalogueService catalogue) {
    this.jdbc = jdbc;
    this.pricing = pricing;
    this.catalogue = catalogue;
  }

  /** A cart row; the version is what If-Match and cartVersion compare with. */
  record CartRow(UUID id, long version) {}

  /** A locked cart and its lines, as checkout sees it. */
  public record Locked(UUID id, long version, List<OrderPricePreview.Line> lines) {}

  // ------------------------------------------------------------------------------------------
  // Endpoints
  // ------------------------------------------------------------------------------------------

  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_CART_MANAGE + "')")
  @Transactional(readOnly = true)
  public ObjectNode get() {
    UUID retailerId = Portal.retailerId();
    return view(retailerId, active(false));
  }

  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_CART_MANAGE + "')")
  @Transactional
  public ObjectNode replace(JsonNode body, @Nullable String ifMatch) {
    UUID retailerId = Portal.retailerId();
    List<OrderPricePreview.Line> lines = parse(body);
    List<FieldError> errors = new ArrayList<>();
    if (!lines.isEmpty()) {
      ObjectNode preview = pricing.preview(pricing.priceListFor(retailerId), lines);
      for (JsonNode bad : preview.get("unavailable")) {
        for (int i = 0; i < lines.size(); i++) {
          OrderPricePreview.Line line = lines.get(i);
          if (line.productId().toString().equals(bad.get("productId").asString())
              && line.unitId().toString().equals(bad.get("unitId").asString())) {
            errors.add(
                FieldError.atPointer(
                    "/items/" + i + "/productId",
                    bad.get("reason").asString().equals("NO_PRICE")
                        ? "NO_PRICE"
                        : "INVALID_REFERENCE",
                    "The product or unit is not available to you."));
          }
        }
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    CartRow cart = active(true);
    requireVersion(ifMatch, cart == null ? 0 : cart.version());
    UUID cartId = cart == null ? create(retailerId) : cart.id();
    jdbc.sql("DELETE FROM core.cart_items WHERE cart_id = :id").param("id", cartId).update();
    UUID actor = CurrentUsers.require().id();
    for (OrderPricePreview.Line line : lines) {
      insertItem(cartId, line.productId(), line.unitId(), line.quantity(), actor);
    }
    touch(cartId, retailerId, actor);
    return view(retailerId, active(false));
  }

  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_CART_MANAGE + "')")
  @Transactional
  public ObjectNode clear() {
    UUID retailerId = Portal.retailerId();
    CartRow cart = active(true);
    if (cart != null) {
      jdbc.sql("DELETE FROM core.cart_items WHERE cart_id = :id").param("id", cart.id()).update();
      touch(cart.id(), retailerId, CurrentUsers.require().id());
    }
    return view(retailerId, active(false));
  }

  /** Copies the paid lines of one of the retailer's orders into the cart (quantities add up). */
  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_CART_MANAGE + "')")
  @Transactional
  public ObjectNode reorder(UUID orderId) {
    UUID retailerId = Portal.retailerId();
    boolean own =
        jdbc.sql("SELECT EXISTS (SELECT 1 FROM core.orders WHERE id = :id AND retailer_id = :r)")
            .param("id", orderId)
            .param("r", retailerId)
            .query(Boolean.class)
            .single();
    if (!own) {
      throw ApiException.notFound();
    }
    record Copy(UUID productId, UUID unitId, long quantity, boolean orderable) {}
    List<Copy> copies =
        jdbc.sql(
                "SELECT l.product_id, l.unit_id, l.qty_ordered,"
                    + " (p.status = 'ACTIVE' AND u.status = 'ACTIVE') AS orderable FROM core.order_lines l"
                    + " JOIN core.products p ON p.id = l.product_id JOIN core.product_units u ON u.id = l.unit_id"
                    + " WHERE l.order_id = :id AND NOT l.is_free ORDER BY l.line_no")
            .param("id", orderId)
            .query((rs, n) ->
                new Copy(
                    UUID.fromString(rs.getString(1)),
                    UUID.fromString(rs.getString(2)),
                    rs.getLong(3),
                    rs.getBoolean(4)))
            .list();
    CartRow cart = active(true);
    UUID cartId = cart == null ? create(retailerId) : cart.id();
    UUID actor = CurrentUsers.require().id();
    List<String> skipped = new ArrayList<>();
    for (Copy copy : copies) {
      if (!copy.orderable()) {
        skipped.add(copy.productId().toString());
        continue;
      }
      jdbc.sql(
              "INSERT INTO core.cart_items (id, tenant_id, cart_id, product_id, unit_id, qty, created_by, updated_by)"
                  + " VALUES (:id, :t, :cart, :product, :unit, :qty, :actor, :actor)"
                  + " ON CONFLICT (tenant_id, cart_id, product_id, unit_id) DO UPDATE SET"
                  + " qty = LEAST(core.cart_items.qty + EXCLUDED.qty, "
                  + MAX_QUANTITY
                  + "),"
                  + " updated_at = now(), updated_by = EXCLUDED.updated_by, version = core.cart_items.version + 1")
          .param("id", Ids.newId())
          .param("t", TenantContext.requireTenantId())
          .param("cart", cartId)
          .param("product", copy.productId())
          .param("unit", copy.unitId())
          .param("qty", Math.min(copy.quantity(), MAX_QUANTITY))
          .param("actor", actor)
          .update();
    }
    touch(cartId, retailerId, actor);
    ObjectNode out = view(retailerId, active(false));
    ArrayNode skippedNode = out.putArray("skippedProductIds");
    skipped.forEach(skippedNode::add);
    return out;
  }

  // ------------------------------------------------------------------------------------------
  // Used by checkout (same module)
  // ------------------------------------------------------------------------------------------

  /** The caller's ACTIVE cart locked for checkout, or null when there is none. */
  @Transactional(propagation = Propagation.MANDATORY)
  public @Nullable Locked lockForCheckout() {
    CartRow cart = active(true);
    if (cart == null) {
      return null;
    }
    List<OrderPricePreview.Line> lines = items(cart.id());
    return new Locked(cart.id(), cart.version(), lines);
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void markConverted(UUID cartId, UUID orderId) {
    jdbc.sql(
            "UPDATE core.carts SET status = 'CONVERTED', converted_order_id = :order, last_activity_at = now(),"
                + " updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("order", orderId)
        .param("actor", CurrentUsers.require().id())
        .param("id", cartId)
        .update();
  }

  // ------------------------------------------------------------------------------------------
  // Internals
  // ------------------------------------------------------------------------------------------

  private @Nullable CartRow active(boolean lock) {
    return jdbc.sql(
            "SELECT id, version FROM core.carts WHERE user_id = :u AND status = 'ACTIVE'"
                + (lock ? " FOR UPDATE" : ""))
        .param("u", CurrentUsers.require().id())
        .query((rs, n) -> new CartRow(UUID.fromString(rs.getString(1)), rs.getLong(2)))
        .optional()
        .orElse(null);
  }

  private UUID create(UUID retailerId) {
    UUID id = Ids.newId();
    UUID actor = CurrentUsers.require().id();
    try {
      jdbc.sql(
              "INSERT INTO core.carts (id, tenant_id, retailer_id, user_id, warehouse_id, created_by, updated_by)"
                  + " SELECT :id, :t, :r, :u, ro.warehouse_id, :u, :u FROM core.retailers r"
                  + " JOIN core.routes ro ON ro.id = r.route_id WHERE r.id = :r")
          .param("id", id)
          .param("t", TenantContext.requireTenantId())
          .param("r", retailerId)
          .param("u", actor)
          .update();
    } catch (DuplicateKeyException e) {
      throw ApiException.withData(ErrorCode.CART_VERSION_CONFLICT, Map.of("currentVersion", 1));
    }
    return id;
  }

  private void insertItem(UUID cartId, UUID productId, UUID unitId, long quantity, UUID actor) {
    jdbc.sql(
            "INSERT INTO core.cart_items (id, tenant_id, cart_id, product_id, unit_id, qty, created_by, updated_by)"
                + " VALUES (:id, :t, :cart, :product, :unit, :qty, :actor, :actor)")
        .param("id", Ids.newId())
        .param("t", TenantContext.requireTenantId())
        .param("cart", cartId)
        .param("product", productId)
        .param("unit", unitId)
        .param("qty", quantity)
        .param("actor", actor)
        .update();
  }

  /**
   * Moves the version, the activity time and the warehouse (the route's, which may have changed).
   */
  private void touch(UUID cartId, UUID retailerId, UUID actor) {
    jdbc.sql(
            "UPDATE core.carts SET version = version + 1, last_activity_at = now(), updated_at = now(),"
                + " updated_by = :actor, warehouse_id = (SELECT ro.warehouse_id FROM core.retailers r"
                + " JOIN core.routes ro ON ro.id = r.route_id WHERE r.id = :r) WHERE id = :id")
        .param("actor", actor)
        .param("r", retailerId)
        .param("id", cartId)
        .update();
  }

  private List<OrderPricePreview.Line> items(UUID cartId) {
    return jdbc.sql(
            "SELECT product_id, unit_id, qty FROM core.cart_items WHERE cart_id = :id ORDER BY created_at, id")
        .param("id", cartId)
        .query((rs, n) ->
            new OrderPricePreview.Line(
                UUID.fromString(rs.getString(1)), UUID.fromString(rs.getString(2)), rs.getLong(3)))
        .list();
  }

  private ObjectNode view(UUID retailerId, @Nullable CartRow cart) {
    List<OrderPricePreview.Line> lines = cart == null ? List.of() : items(cart.id());
    ObjectNode out = pricing.preview(pricing.priceListFor(retailerId), lines);
    if (cart == null) {
      out.putNull("id");
    } else {
      out.put("id", cart.id().toString());
    }
    out.put("version", cart == null ? 0 : cart.version());
    out.put("itemCount", lines.size());
    Map<UUID, String> hints =
        catalogue.hints(
            retailerId, lines.stream().map(OrderPricePreview.Line::productId).distinct().toList());
    for (JsonNode line : out.get("lines")) {
      ((ObjectNode) line)
          .put(
              "availability",
              hints.getOrDefault(UUID.fromString(line.get("productId").asString()), "OUT"));
    }
    return out;
  }

  private static void requireVersion(@Nullable String ifMatch, long current) {
    if (ifMatch == null || ifMatch.isBlank()) {
      throw new ApiException(ErrorCode.PRECONDITION_REQUIRED);
    }
    String value = ifMatch.trim();
    if (value.startsWith("W/")) {
      value = value.substring(2);
    }
    value = value.replace("\"", "");
    if (!value.equals(Long.toString(current))) {
      throw ApiException.withData(
          ErrorCode.CART_VERSION_CONFLICT, Map.of("currentVersion", current));
    }
  }

  private static List<OrderPricePreview.Line> parse(JsonNode body) {
    List<FieldError> errors = new ArrayList<>();
    List<OrderPricePreview.Line> out = new ArrayList<>();
    if (!body.isObject()) {
      throw ApiException.validation(
          FieldError.atPointer("", "INVALID_TYPE", "Send a JSON object."));
    }
    body.propertyNames().stream()
        .filter(name -> !name.equals("items"))
        .forEach(name ->
            errors.add(
                FieldError.atPointer("/" + name, "UNKNOWN_FIELD", "This field does not exist.")));
    JsonNode items = body.get("items");
    if (items == null || !items.isArray()) {
      errors.add(FieldError.atPointer("/items", "REQUIRED", "Send the items array."));
    } else if (items.size() > MAX_ITEMS) {
      errors.add(FieldError.atPointer("/items", "MAX_ITEMS", "A cart has at most 200 items."));
    } else {
      Set<String> seen = new HashSet<>();
      for (int i = 0; i < items.size(); i++) {
        JsonNode item = items.get(i);
        String at = "/items/" + i;
        if (!item.isObject()) {
          errors.add(FieldError.atPointer(at, "INVALID_TYPE", "Send an object."));
          continue;
        }
        item.propertyNames().stream()
            .filter(name -> !Set.of("productId", "unitId", "quantity").contains(name))
            .forEach(name ->
                errors.add(
                    FieldError.atPointer(
                        at + "/" + name, "UNKNOWN_FIELD", "This field does not exist.")));
        UUID product = id(item, "productId", at, errors);
        UUID unit = id(item, "unitId", at, errors);
        JsonNode quantity = item.get("quantity");
        if (quantity == null
            || !quantity.isIntegralNumber()
            || !quantity.canConvertToLong()
            || quantity.asLong() < 1
            || quantity.asLong() > MAX_QUANTITY) {
          errors.add(
              FieldError.atPointer(
                  at + "/quantity", "INVALID_VALUE", "Use a whole number from 1 to 1,000,000."));
        } else if (product != null && unit != null) {
          if (seen.add(product + "|" + unit)) {
            out.add(new OrderPricePreview.Line(product, unit, quantity.asLong()));
          } else {
            errors.add(
                FieldError.atPointer(at, "DUPLICATE", "Send one item per product and unit."));
          }
        }
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    return out;
  }

  private static @Nullable UUID id(JsonNode item, String name, String at, List<FieldError> errors) {
    JsonNode node = item.get(name);
    if (node == null || node.isNull()) {
      errors.add(FieldError.atPointer(at + "/" + name, "REQUIRED", "This is required."));
      return null;
    }
    try {
      return UUID.fromString(node.asString());
    } catch (IllegalArgumentException | UnsupportedOperationException e) {
      errors.add(FieldError.atPointer(at + "/" + name, "INVALID_FORMAT", "Use an id."));
      return null;
    }
  }
}
