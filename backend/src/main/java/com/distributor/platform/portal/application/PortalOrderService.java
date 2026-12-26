package com.distributor.platform.portal.application;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.orders.application.OrderPricePreview;
import com.distributor.platform.orders.application.OrderService;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Checkout, tracking and cancellation for retailer users (BE-8.03). Checkout goes through the one
 * order service with source PORTAL, so credit, duplicate, stock and scheme rules are the staff
 * ones. Portal order responses never carry hold reasons, discount-cap or credit details; an order
 * on hold is shown as "under review" (D50).
 */
@Service
public class PortalOrderService {

  private static final Set<String> LIST_PARAMS = Set.of("status", "limit", "cursor");
  private static final Set<String> CHECKOUT_FIELDS =
      Set.of("cartVersion", "note", "reduceToAvailable");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final OrderService orders;
  private final PortalCartService carts;
  private final TransactionTemplate tx;

  public PortalOrderService(
      JdbcClient jdbc,
      JsonMapper json,
      OrderService orders,
      PortalCartService carts,
      PlatformTransactionManager manager) {
    this.jdbc = jdbc;
    this.json = json;
    this.orders = orders;
    this.carts = carts;
    this.tx = new TransactionTemplate(manager);
  }

  // ------------------------------------------------------------------------------------------
  // Checkout
  // ------------------------------------------------------------------------------------------

  /**
   * Places the current cart: {cartVersion, note?, reduceToAvailable?}. A shortage on a paid line
   * refuses the whole order (STOCK_INSUFFICIENT) unless reduceToAvailable is set, which lowers the
   * short lines to what is available (D21) and tells the caller what changed.
   */
  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_ORDERS_CREATE + "')")
  public ObjectNode place(JsonNode body) {
    Portal.retailerId();
    List<FieldError> errors = new ArrayList<>();
    if (!body.isObject()) {
      throw ApiException.validation(
          FieldError.atPointer("", "INVALID_TYPE", "Send a JSON object."));
    }
    body.propertyNames().stream()
        .filter(name -> !CHECKOUT_FIELDS.contains(name))
        .forEach(name ->
            errors.add(
                FieldError.atPointer("/" + name, "UNKNOWN_FIELD", "This field does not exist.")));
    JsonNode version = body.get("cartVersion");
    if (version == null || !version.isIntegralNumber() || !version.canConvertToLong()) {
      errors.add(FieldError.atPointer("/cartVersion", "REQUIRED", "Send the cart version."));
    }
    JsonNode note = body.get("note");
    if (note != null && !note.isNull() && (!note.isString() || note.asString().length() > 500)) {
      errors.add(FieldError.atPointer("/note", "LENGTH", "Use up to 500 characters."));
    }
    JsonNode reduce = body.get("reduceToAvailable");
    if (reduce != null && !reduce.isBoolean()) {
      errors.add(FieldError.atPointer("/reduceToAvailable", "INVALID_TYPE", "Use true or false."));
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    long cartVersion = Objects.requireNonNull(version).asLong();
    String text = note == null || note.isNull() ? null : note.asString();
    try {
      return attempt(cartVersion, text, null, null);
    } catch (ApiException e) {
      if (e.code() != ErrorCode.STOCK_INSUFFICIENT || reduce == null || !reduce.asBoolean()) {
        throw e;
      }
      return attempt(cartVersion, text, availability(e), e);
    }
  }

  private record Shortage(UUID productId, long requestedBase, long availableBase) {}

  private Map<UUID, Shortage> availability(ApiException e) {
    Map<UUID, Shortage> out = new LinkedHashMap<>();
    for (FieldError error : e.errors()) {
      Map<String, Object> data = error.data();
      if (data == null || !"STOCK_INSUFFICIENT".equals(error.code())) {
        continue;
      }
      UUID product = UUID.fromString(String.valueOf(data.get("productId")));
      out.put(
          product,
          new Shortage(product, number(data, "requestedBase"), number(data, "availableBase")));
    }
    return out;
  }

  private static long number(Map<String, Object> data, String name) {
    return ((Number) Objects.requireNonNull(data.get(name))).longValue();
  }

  /** One checkout transaction; nothing is kept when it throws, so a retry starts clean. */
  private ObjectNode attempt(
      long cartVersion,
      @Nullable String note,
      @Nullable Map<UUID, Shortage> shortages,
      @Nullable ApiException original) {
    return Objects.requireNonNull(
        tx.execute(status -> {
          PortalCartService.Locked cart = carts.lockForCheckout();
          if (cart == null || cart.lines().isEmpty()) {
            throw new ApiException(ErrorCode.CART_EMPTY);
          }
          if (cart.version() != cartVersion) {
            throw ApiException.withData(
                ErrorCode.CART_VERSION_CONFLICT, Map.of("currentVersion", cart.version()));
          }
          List<OrderPricePreview.Line> lines =
              shortages == null ? cart.lines() : reduce(cart.lines(), shortages);
          if (lines.isEmpty()) {
            throw Objects.requireNonNull(original);
          }
          ObjectNode order = orders.create(orderBody(lines, note));
          carts.markConverted(cart.id(), UUID.fromString(order.get("id").asString()));
          ObjectNode view = portalView(order);
          if (shortages != null) {
            ArrayNode reduced = view.putArray("reducedLines");
            for (Shortage s : shortages.values()) {
              ObjectNode item = reduced.addObject();
              item.put("productId", s.productId().toString());
              item.put("requestedBase", s.requestedBase());
              item.put("availableBase", s.availableBase());
            }
          }
          return view;
        }));
  }

  private ObjectNode orderBody(List<OrderPricePreview.Line> lines, @Nullable String note) {
    ObjectNode body = json.createObjectNode();
    ArrayNode array = body.putArray("lines");
    for (OrderPricePreview.Line line : lines) {
      ObjectNode item = array.addObject();
      item.put("productId", line.productId().toString());
      item.put("unitId", line.unitId().toString());
      item.put("quantity", line.quantity());
    }
    if (note != null) {
      body.put("note", note);
    }
    body.put("submit", true);
    return body;
  }

  /** Lowers each short product to what is available, in cart order; lines left at zero drop out. */
  private List<OrderPricePreview.Line> reduce(
      List<OrderPricePreview.Line> lines, Map<UUID, Shortage> shortages) {
    UUID[] units =
        lines.stream().map(OrderPricePreview.Line::unitId).distinct().toArray(UUID[]::new);
    Map<UUID, Long> factors = new HashMap<>();
    jdbc.sql("SELECT id, factor_to_base FROM core.product_units WHERE id = ANY (:ids)")
        .param("ids", units)
        .query((rs, n) -> {
          factors.put(UUID.fromString(rs.getString(1)), rs.getLong(2));
          return null;
        })
        .list();
    Map<UUID, Long> remaining = new HashMap<>();
    shortages.values().forEach(s -> remaining.put(s.productId(), s.availableBase()));
    List<OrderPricePreview.Line> out = new ArrayList<>();
    for (OrderPricePreview.Line line : lines) {
      Long left = remaining.get(line.productId());
      if (left == null) {
        out.add(line);
        continue;
      }
      long factor = Objects.requireNonNull(factors.get(line.unitId()));
      long take = Math.min(line.quantity(), left / factor);
      remaining.put(line.productId(), left - take * factor);
      if (take > 0) {
        out.add(new OrderPricePreview.Line(line.productId(), line.unitId(), take));
      }
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------
  // Tracking
  // ------------------------------------------------------------------------------------------

  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_ORDERS_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    Portal.retailerId();
    Portal.allowOnly(params, LIST_PARAMS);
    Page<ObjectNode> page = orders.list(params);
    return new Page<>(page.items().stream().map(this::portalView).toList(), page.nextCursor());
  }

  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_ORDERS_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode get(UUID id) {
    Portal.retailerId();
    ObjectNode view = portalView(orders.get(id));
    ArrayNode timeline = view.putArray("timeline");
    for (JsonNode row : orders.history(id).get("items")) {
      ObjectNode item = timeline.addObject();
      String to = row.get("to").asString();
      item.put("at", row.get("at").asString());
      item.put("status", to);
      item.put("displayStatus", display(to));
      JsonNode reason = row.get("reason");
      if ((to.equals("REJECTED") || to.equals("CANCELLED")) && reason != null && !reason.isNull()) {
        item.put("reason", reason.asString());
      }
    }
    jdbc.sql(
            "SELECT d.status, d.occurred_at, d.invoice_no, d.invoice_total_minor, d.currency,"
                + " d.occurred_at + make_interval(days => (SELECT return_window_days FROM core.tenant_settings))"
                + " AS return_window_ends FROM core.deliveries d"
                + " WHERE d.order_id = :id ORDER BY d.attempt_no DESC LIMIT 1")
        .param("id", id)
        .query((rs, n) -> {
          ObjectNode delivery = view.putObject("delivery");
          delivery.put("status", rs.getString("status"));
          OffsetDateTime at = rs.getObject("occurred_at", OffsetDateTime.class);
          if (at == null) {
            delivery.putNull("occurredAt");
          } else {
            delivery.put("occurredAt", at.toInstant().toString());
          }
          OffsetDateTime windowEnds = rs.getObject("return_window_ends", OffsetDateTime.class);
          boolean delivered =
              rs.getString("status").equals("DELIVERED")
                  || rs.getString("status").equals("PARTIALLY_DELIVERED");
          if (windowEnds == null || !delivered) {
            delivery.putNull("returnWindowEndsAt");
          } else {
            delivery.put("returnWindowEndsAt", windowEnds.toInstant().toString());
          }
          if (rs.getString("invoice_no") == null) {
            delivery.putNull("invoiceNo");
            delivery.putNull("invoiceTotal");
          } else {
            delivery.put("invoiceNo", rs.getString("invoice_no"));
            ObjectNode total = delivery.putObject("invoiceTotal");
            total.put("amountMinor", rs.getLong("invoice_total_minor"));
            total.put("currency", rs.getString("currency").trim());
          }
          return null;
        })
        .list();
    Map<String, Long> deliveredByLine = new java.util.HashMap<>();
    jdbc.sql(
            "SELECT dl.order_line_id, dl.qty_delivered_base FROM core.delivery_lines dl JOIN core.deliveries d"
                + " ON d.id = dl.delivery_id WHERE d.order_id = :id AND d.status IN ('DELIVERED','PARTIALLY_DELIVERED')"
                + " AND dl.qty_delivered_base IS NOT NULL")
        .param("id", id)
        .query((rs, n) -> {
          deliveredByLine.merge(
              rs.getString("order_line_id"), rs.getLong("qty_delivered_base"), Long::sum);
          return null;
        })
        .list();
    JsonNode lines = view.get("lines");
    if (lines != null) {
      for (JsonNode line : lines) {
        Long delivered = deliveredByLine.get(line.get("id").asString());
        if (delivered == null) {
          ((ObjectNode) line).putNull("deliveredBase");
        } else {
          ((ObjectNode) line).put("deliveredBase", delivered);
        }
      }
    }
    return view;
  }

  /**
   * The retailer can cancel until the distributor starts work on the order (SUBMITTED, ON_HOLD).
   */
  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_ORDERS_CREATE + "')")
  @Transactional
  public ObjectNode cancel(UUID id, JsonNode body) {
    Portal.retailerId();
    ObjectNode current = orders.get(id);
    String status = current.get("status").asString();
    if (!status.equals("SUBMITTED") && !status.equals("ON_HOLD")) {
      throw ApiException.withData(
          ErrorCode.ORDER_INVALID_TRANSITION,
          Map.of("currentStatus", status, "allowedActions", List.of()));
    }
    return portalView(orders.cancel(id, body));
  }

  // ------------------------------------------------------------------------------------------
  // What a retailer may see of an order
  // ------------------------------------------------------------------------------------------

  private ObjectNode portalView(ObjectNode order) {
    String status = order.get("status").asString();
    Portal.remove(
        order,
        "holdReasons",
        "approvedBy",
        "createdBy",
        "warehouseId",
        "routeId",
        "priceListId",
        "retailer");
    order.put("displayStatus", display(status));
    ArrayNode actions = order.putArray("allowedActions");
    if (status.equals("ON_HOLD") || status.equals("SUBMITTED")) {
      actions.add("cancel");
    }
    if (status.equals("ON_HOLD")) {
      order.putNull("statusReason");
    }
    JsonNode lines = order.get("lines");
    if (lines != null) {
      for (JsonNode line : lines) {
        Portal.remove((ObjectNode) line, "manualDiscountBps", "manualDiscount");
      }
    }
    return order;
  }

  private static String display(String status) {
    return status.equals("ON_HOLD") ? "UNDER_REVIEW" : status;
  }
}
