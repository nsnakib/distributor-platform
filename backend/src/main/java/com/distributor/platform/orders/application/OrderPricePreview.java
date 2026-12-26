package com.distributor.platform.orders.application;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.orders.domain.PricingEngine.FreeLine;
import com.distributor.platform.orders.domain.PricingEngine.PricedLine;
import com.distributor.platform.orders.domain.PricingEngine.Result;
import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Prices a basket exactly as an order would be priced, without storing anything: the retailer
 * portal shows it as the cart (BE-8.03). It reuses {@link OrderPricer}, so the preview and the
 * order that follows can never disagree on price, scheme or free goods.
 */
@Service
public class OrderPricePreview {

  /** One basket line. */
  public record Line(UUID productId, UUID unitId, long quantity) {}

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final OrderPricer pricer;
  private final Clock clock;

  public OrderPricePreview(JdbcClient jdbc, JsonMapper json, OrderPricer pricer, Clock clock) {
    this.jdbc = jdbc;
    this.json = json;
    this.pricer = pricer;
    this.clock = clock;
  }

  /** The price list an order of this retailer is priced with: its own, else the tenant default. */
  @Transactional(readOnly = true)
  public UUID priceListFor(UUID retailerId) {
    record Own(@Nullable UUID priceListId) {}
    UUID own =
        jdbc.sql("SELECT price_list_id FROM core.retailers WHERE id = :id")
            .param("id", retailerId)
            .query((rs, n) ->
                new Own(rs.getString(1) == null ? null : UUID.fromString(rs.getString(1))))
            .optional()
            .orElseThrow(ApiException::notFound)
            .priceListId();
    if (own != null) {
      return own;
    }
    return jdbc.sql("SELECT id FROM core.price_lists WHERE is_default AND status = 'ACTIVE'")
        .query((rs, n) -> UUID.fromString(rs.getString(1)))
        .optional()
        .orElseThrow(() ->
            ApiException.validation(
                FieldError.atPointer("/retailerId", "NO_PRICE_LIST", "No price list is set.")));
  }

  /**
   * Prices the lines. A line that cannot be priced (archived product, no price) is listed under
   * {@code unavailable} instead of failing the whole basket.
   */
  @Transactional(readOnly = true)
  public ObjectNode preview(UUID priceListId, List<Line> lines) {
    boolean includesTax =
        jdbc.sql("SELECT prices_include_tax FROM core.tenant_settings")
            .query(Boolean.class)
            .single();
    String currency =
        jdbc.sql("SELECT currency FROM core.price_lists WHERE id = :id")
            .param("id", priceListId)
            .query((rs, n) -> rs.getString(1).trim())
            .single();
    LocalDate today = LocalDate.now(clock);
    List<OrderPricer.Input> good = new ArrayList<>();
    ArrayNode unavailable = json.createArrayNode();
    for (Line line : lines) {
      OrderPricer.Input input =
          new OrderPricer.Input(line.productId(), line.unitId(), line.quantity(), 0);
      try {
        pricer.price(priceListId, includesTax, today, List.of(input));
        good.add(input);
      } catch (ApiException e) {
        ObjectNode item = unavailable.addObject();
        item.put("productId", line.productId().toString());
        item.put("unitId", line.unitId().toString());
        item.put("quantity", line.quantity());
        item.put(
            "reason",
            e.errors().isEmpty() || !"NO_PRICE".equals(e.errors().get(0).code())
                ? "UNAVAILABLE"
                : "NO_PRICE");
      }
    }
    ObjectNode out = json.createObjectNode();
    out.put("currency", currency);
    out.put("pricesIncludeTax", includesTax);
    ArrayNode items = out.putArray("lines");
    ArrayNode free = out.putArray("freeLines");
    long subtotal = 0;
    long discount = 0;
    long tax = 0;
    long total = 0;
    if (!good.isEmpty()) {
      OrderPricer.Priced priced = pricer.price(priceListId, includesTax, today, good);
      Result result = priced.result();
      Map<UUID, String> unitNames = unitNames(good);
      for (PricedLine line : result.lines()) {
        var item = line.request().item();
        String[] names = Objects.requireNonNull(priced.names().get(item.productId()));
        ObjectNode node = items.addObject();
        node.put("productId", item.productId().toString());
        node.put("unitId", item.unitId().toString());
        node.put("sku", names[0]);
        node.put("productName", names[1]);
        node.put("unitName", unitNames.get(item.unitId()));
        node.put("quantity", line.request().quantity());
        node.set("unitPrice", money(line.request().unitPriceMinor(), currency));
        node.set("grossAmount", money(line.grossMinor(), currency));
        if (line.rule() == null) {
          node.putNull("scheme");
        } else {
          ObjectNode scheme = node.putObject("scheme");
          scheme.put("id", line.rule().id().toString());
          scheme.put("name", line.rule().name());
          scheme.put("type", line.rule().type().name());
        }
        node.set("discount", money(line.ruleDiscountMinor(), currency));
        node.set("netAmount", money(line.netMinor(), currency));
        node.set("taxAmount", money(line.taxMinor(), currency));
        node.set("lineTotal", money(line.lineTotalMinor(), currency));
      }
      for (FreeLine line : result.freeLines()) {
        String[] names = Objects.requireNonNull(priced.names().get(line.item().productId()));
        ObjectNode node = free.addObject();
        node.put("productId", line.item().productId().toString());
        node.put("unitId", line.unitId().toString());
        node.put("sku", names[0]);
        node.put("productName", names[1]);
        node.put("quantity", line.quantity());
        node.put("quantityBase", line.quantityBase());
        node.put("schemeName", line.rule().name());
      }
      subtotal = result.subtotalMinor();
      discount = result.discountMinor();
      tax = result.taxMinor();
      total = result.totalMinor();
    }
    ObjectNode totals = out.putObject("totals");
    totals.set("gross", money(subtotal, currency));
    totals.set("discount", money(discount, currency));
    totals.set("tax", money(tax, currency));
    totals.set("total", money(total, currency));
    out.set("unavailable", unavailable);
    return out;
  }

  private Map<UUID, String> unitNames(List<OrderPricer.Input> inputs) {
    Map<UUID, String> names = new HashMap<>();
    UUID[] ids = inputs.stream().map(OrderPricer.Input::unitId).distinct().toArray(UUID[]::new);
    jdbc.sql("SELECT id, unit_name FROM core.product_units WHERE id = ANY (:ids)")
        .param("ids", ids)
        .query((rs, n) -> {
          names.put(UUID.fromString(rs.getString(1)), rs.getString(2));
          return null;
        })
        .list();
    return names;
  }

  private ObjectNode money(long amountMinor, String currency) {
    ObjectNode node = json.createObjectNode();
    node.put("amountMinor", amountMinor);
    node.put("currency", currency);
    return node;
  }
}
