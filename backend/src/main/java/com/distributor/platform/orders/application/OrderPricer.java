package com.distributor.platform.orders.application;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.orders.domain.PricingEngine;
import com.distributor.platform.orders.domain.PricingEngine.FreeLine;
import com.distributor.platform.orders.domain.PricingEngine.Item;
import com.distributor.platform.orders.domain.PricingEngine.LineRequest;
import com.distributor.platform.orders.domain.PricingEngine.PricedLine;
import com.distributor.platform.orders.domain.PricingEngine.Result;
import com.distributor.platform.orders.domain.PricingEngine.Rule;
import com.distributor.platform.orders.domain.PricingEngine.RuleType;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Loads prices, tax rates and discount rules for an order's lines, runs the pure {@link
 * PricingEngine} and writes the lines. The whole line set is replaced on every edit, so an order
 * always reflects one consistent pricing run.
 */
@Component
class OrderPricer {

  /** What a caller asks for on one line. */
  record Input(UUID productId, UUID unitId, long quantity, int manualDiscountBps) {}

  /** A priced order, ready to store. */
  record Priced(Result result, Map<UUID, String[]> names) {}

  private record Row(Item item, long price, boolean hasPrice, String sku, String name) {}

  private final JdbcClient jdbc;

  OrderPricer(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  Priced price(UUID priceListId, boolean includesTax, LocalDate day, List<Input> inputs) {
    List<FieldError> errors = new ArrayList<>();
    List<LineRequest> requests = new ArrayList<>();
    Map<UUID, String[]> names = new HashMap<>();
    for (int i = 0; i < inputs.size(); i++) {
      Input input = inputs.get(i);
      Row row = load(priceListId, day, input);
      if (row == null) {
        errors.add(
            FieldError.atPointer(
                "/lines/" + i + "/productId",
                "INVALID_REFERENCE",
                "The product or unit is not available."));
        continue;
      }
      if (!row.hasPrice()) {
        errors.add(
            FieldError.atPointer(
                "/lines/" + i + "/unitId",
                "NO_PRICE",
                "No price for " + row.sku() + " in this price list."));
        continue;
      }
      names.put(input.productId(), new String[] {row.sku(), row.name()});
      requests.add(
          new LineRequest(row.item(), input.quantity(), input.manualDiscountBps(), row.price()));
    }
    if (!errors.isEmpty()) {
      boolean onlyPrices = errors.stream().allMatch(e -> "NO_PRICE".equals(e.code()));
      throw new ApiException(
          onlyPrices ? ErrorCode.ORDER_NO_PRICE : ErrorCode.ORDER_PRODUCT_INACTIVE,
          null,
          Map.of(),
          errors,
          null);
    }
    return new Priced(
        PricingEngine.price(requests, rules(priceListId, day, requests), includesTax), names);
  }

  /** Replaces the lines of the order and its totals; returns the stored free-line ids by parent. */
  void store(UUID orderId, Priced priced, UUID actor) {
    jdbc.sql("DELETE FROM core.order_lines WHERE order_id = :id AND parent_line_id IS NOT NULL")
        .param("id", orderId)
        .update();
    jdbc.sql("DELETE FROM core.order_lines WHERE order_id = :id").param("id", orderId).update();
    UUID tenant = TenantContext.requireTenantId();
    int lineNo = 1;
    Result result = priced.result();
    for (int i = 0; i < result.lines().size(); i++) {
      PricedLine line = result.lines().get(i);
      Item item = line.request().item();
      String[] names = java.util.Objects.requireNonNull(priced.names().get(item.productId()));
      UUID id = Ids.newId();
      insert(
          id,
          tenant,
          orderId,
          lineNo++,
          item,
          item.unitId(),
          item.unitFactor(),
          line.request().quantity(),
          names,
          false,
          null,
          line.request().unitPriceMinor(),
          line.rule(),
          line.ruleDiscountMinor(),
          line.request().manualDiscountBps(),
          line.manualDiscountMinor(),
          line.taxMinor(),
          line.lineTotalMinor(),
          actor);
      for (FreeLine free : result.freeLines()) {
        if (free.parentIndex() == i) {
          insert(
              Ids.newId(),
              tenant,
              orderId,
              lineNo++,
              free.item(),
              free.unitId(),
              free.unitFactor(),
              free.quantity(),
              names,
              true,
              id,
              0,
              free.rule(),
              0,
              0,
              0,
              0,
              0,
              actor);
        }
      }
    }
    jdbc.sql(
            "UPDATE core.orders SET subtotal_minor = :sub, discount_minor = :disc, tax_minor = :tax, total_minor = :total,"
                + " updated_at = now(), updated_by = :actor WHERE id = :id")
        .param("sub", result.subtotalMinor())
        .param("disc", result.discountMinor())
        .param("tax", result.taxMinor())
        .param("total", result.totalMinor())
        .param("actor", actor)
        .param("id", orderId)
        .update();
  }

  private void insert(
      UUID id,
      UUID tenant,
      UUID orderId,
      int lineNo,
      Item item,
      UUID unitId,
      long factor,
      long quantity,
      String[] names,
      boolean free,
      @Nullable UUID parent,
      long unitPrice,
      @Nullable Rule rule,
      long ruleDiscount,
      int manualBps,
      long manualMinor,
      long tax,
      long lineTotal,
      UUID actor) {
    jdbc.sql(
            "INSERT INTO core.order_lines (id, tenant_id, order_id, line_no, product_id, unit_id, sku_snapshot,"
                + " product_name_snapshot, unit_factor, qty_ordered, is_free, parent_line_id, unit_price_minor,"
                + " discount_rule_id, rule_discount_minor, manual_discount_bp, manual_discount_minor, tax_category,"
                + " tax_rate_bp, tax_minor, line_total_minor, created_by, updated_by) VALUES (:id, :t, :order, :no,"
                + " :product, :unit, :sku, :name, :factor, :qty, :free, :parent, :price, :rule, :ruleDiscount, :bps,"
                + " :manual, :taxCategory, :taxRate, :tax, :total, :actor, :actor)")
        .param("id", id)
        .param("t", tenant)
        .param("order", orderId)
        .param("no", lineNo)
        .param("product", item.productId())
        .param("unit", unitId)
        .param("sku", names[0])
        .param("name", names[1])
        .param("factor", factor)
        .param("qty", quantity)
        .param("free", free)
        .param("parent", parent)
        .param("price", unitPrice)
        .param("rule", rule == null ? null : rule.id())
        .param("ruleDiscount", ruleDiscount)
        .param("bps", manualBps)
        .param("manual", manualMinor)
        .param("taxCategory", item.taxCategory())
        .param("taxRate", item.taxRateBps())
        .param("tax", tax)
        .param("total", lineTotal)
        .param("actor", actor)
        .update();
  }

  private @Nullable Row load(UUID priceListId, LocalDate day, Input input) {
    return jdbc.sql(
            "SELECT p.id, p.sku, p.name, p.category_id, p.tax_category, u.id AS unit_id, u.factor_to_base,"
                + " (SELECT b.id FROM core.product_units b WHERE b.product_id = p.id AND b.is_base) AS base_unit_id,"
                + " (SELECT t.rate_bp FROM core.tax_rates t WHERE t.category_code = p.tax_category AND t.valid_from <= :day"
                + "   ORDER BY (t.status = 'ACTIVE') DESC, t.valid_from DESC LIMIT 1) AS rate_bp,"
                + " i.price_minor FROM core.products p JOIN core.product_units u ON u.product_id = p.id AND u.id = :unit"
                + " LEFT JOIN core.price_list_items i ON i.price_list_id = :list AND i.product_id = p.id AND i.unit_id = u.id"
                + " WHERE p.id = :product AND p.status = 'ACTIVE' AND u.status = 'ACTIVE'")
        .param("day", java.sql.Date.valueOf(day))
        .param("unit", input.unitId())
        .param("list", priceListId)
        .param("product", input.productId())
        .query((rs, n) -> {
          long price = rs.getLong("price_minor");
          boolean has = !rs.wasNull();
          Item item =
              new Item(
                  UUID.fromString(rs.getString("id")),
                  UUID.fromString(rs.getString("unit_id")),
                  rs.getLong("factor_to_base"),
                  UUID.fromString(rs.getString("base_unit_id")),
                  UUID.fromString(rs.getString("category_id")),
                  rs.getString("tax_category"),
                  rs.getInt("rate_bp"));
          return new Row(item, price, has, rs.getString("sku"), rs.getString("name"));
        })
        .optional()
        .orElse(null);
  }

  private List<Rule> rules(UUID priceListId, LocalDate day, List<LineRequest> requests) {
    if (requests.isEmpty()) {
      return List.of();
    }
    UUID[] products =
        requests.stream().map(r -> r.item().productId()).distinct().toArray(UUID[]::new);
    UUID[] categories =
        requests.stream().map(r -> r.item().categoryId()).distinct().toArray(UUID[]::new);
    return jdbc.sql(
            "SELECT id, name, rule_type, product_id, category_id, percent_bp, flat_amount_minor, buy_qty_base,"
                + " free_qty_base, min_qty_base, priority FROM core.discount_rules WHERE status = 'ACTIVE'"
                + " AND valid_from <= :day AND (valid_to IS NULL OR valid_to >= :day)"
                + " AND (price_list_id IS NULL OR price_list_id = :list)"
                + " AND (product_id = ANY (:products) OR category_id = ANY (:categories))")
        .param("day", java.sql.Date.valueOf(day))
        .param("list", priceListId)
        .param("products", products)
        .param("categories", categories)
        .query((rs, n) ->
            new Rule(
                UUID.fromString(rs.getString("id")),
                rs.getString("name"),
                RuleType.valueOf(rs.getString("rule_type")),
                rs.getString("product_id") == null
                    ? null
                    : UUID.fromString(rs.getString("product_id")),
                rs.getString("category_id") == null
                    ? null
                    : UUID.fromString(rs.getString("category_id")),
                rs.getLong("percent_bp"),
                rs.getLong("flat_amount_minor"),
                rs.getLong("buy_qty_base"),
                rs.getLong("free_qty_base"),
                rs.getLong("min_qty_base"),
                rs.getInt("priority")))
        .list();
  }
}
