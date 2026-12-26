package com.distributor.platform.pricing.application;

import com.distributor.platform.common.crud.CrudService;
import com.distributor.platform.common.crud.Field;
import com.distributor.platform.common.crud.FieldType;
import com.distributor.platform.common.crud.ResourceEngine;
import com.distributor.platform.common.crud.ResourceHooks;
import com.distributor.platform.common.crud.ResourceOperations;
import com.distributor.platform.common.crud.ResourceSpec;
import com.distributor.platform.common.crud.Row;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.web.Page;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Discount rules (percent, flat per unit, buy X get Y). A rule is archived, never deleted. */
@Service
public class DiscountRuleService extends CrudService implements ResourceOperations {

  static final ResourceSpec SPEC =
      ResourceSpec.of(
              "discount_rule",
              "core.discount_rules",
              Field.string("name").required().range(1, 200),
              Field.enumeration("type", "rule_type", "PERCENT", "FLAT_PER_UNIT", "BUY_X_GET_Y")
                  .required()
                  .createOnly(),
              Field.uuid("priceListId", "price_list_id").nullable().references("core.price_lists"),
              Field.uuid("productId", "product_id").nullable().references("core.products"),
              Field.uuid("categoryId", "category_id").nullable().references("core.categories"),
              Field.integer("percentBps", "percent_bp").nullable().range(1, 10000),
              Field.longValue("flatAmountMinor", "flat_amount_minor").nullable().atLeast(1),
              Field.string("currency").nullable().readOnly(),
              Field.longValue("buyQtyBase", "buy_qty_base").nullable().atLeast(1),
              Field.longValue("freeQtyBase", "free_qty_base").nullable().atLeast(1),
              Field.longValue("minQtyBase", "min_qty_base").atLeast(0),
              Field.date("validFrom", "valid_from").required(),
              Field.date("validTo", "valid_to").nullable(),
              Field.integer("priority", "priority").range(0, 100000),
              Field.enumeration("status", "status", "ACTIVE", "INACTIVE", "ARCHIVED").readOnly())
          .filter("type", "rule_type", FieldType.STRING)
          .filter("priceListId", "price_list_id", FieldType.UUID)
          .filter("productId", "product_id", FieldType.UUID)
          .filter("categoryId", "category_id", FieldType.UUID)
          .customFilter("activeOn")
          .sortable("name", "name", "text")
          .sortable("priority", "priority", "integer")
          .sortable("validFrom", "valid_from", "date")
          .searchable("name");

  /** Json name to column name, for the fields that take part in the type rules. */
  private static final Map<String, String> RULE_COLUMNS =
      Map.of(
          "type", "rule_type",
          "productId", "product_id",
          "categoryId", "category_id",
          "percentBps", "percent_bp",
          "flatAmountMinor", "flat_amount_minor",
          "buyQtyBase", "buy_qty_base",
          "freeQtyBase", "free_qty_base",
          "validFrom", "valid_from",
          "validTo", "valid_to");

  public DiscountRuleService(ResourceEngine engine, JdbcClient jdbc) {
    super(engine, SPEC, new Rules(jdbc));
  }

  private record Rules(JdbcClient jdbc) implements ResourceHooks {

    @Override
    public boolean customFilter(String name, String value, Where where, CurrentUser caller) {
      if (!name.equals("activeOn")) {
        return false;
      }
      LocalDate day;
      try {
        day = LocalDate.parse(value);
      } catch (DateTimeParseException e) {
        return false;
      }
      where.and(
          "status = 'ACTIVE' AND valid_from <= ? AND (valid_to IS NULL OR valid_to >= "
              + where.param(day)
              + ")",
          day);
      return true;
    }

    @Override
    public void beforeCreate(Map<String, @Nullable Object> columns, CurrentUser caller) {
      validate(columns);
      if ("FLAT_PER_UNIT".equals(columns.get("rule_type"))) {
        columns.put(
            "currency",
            jdbc.sql(
                    "SELECT default_currency FROM core.tenants WHERE id = core.current_tenant_id()")
                .query(String.class)
                .single());
      }
    }

    @Override
    public void beforeUpdate(
        UUID id,
        Map<String, @Nullable Object> current,
        Map<String, @Nullable Object> changes,
        CurrentUser caller) {
      Map<String, @Nullable Object> merged = new HashMap<>();
      RULE_COLUMNS.forEach((json, column) -> merged.put(column, current.get(json)));
      merged.putAll(changes);
      validate(merged);
    }

    private static void validate(Map<String, @Nullable Object> rule) {
      boolean product = rule.get("product_id") != null;
      boolean category = rule.get("category_id") != null;
      if (product == category) {
        throw invalid("Give exactly one of productId and categoryId.");
      }
      String type = String.valueOf(rule.get("rule_type"));
      boolean percent = rule.get("percent_bp") != null;
      boolean flat = rule.get("flat_amount_minor") != null;
      boolean buy = rule.get("buy_qty_base") != null;
      boolean free = rule.get("free_qty_base") != null;
      switch (type) {
        case "PERCENT" -> {
          if (!percent || flat || buy || free) {
            throw invalid("A percent rule needs percentBps and nothing else.");
          }
        }
        case "FLAT_PER_UNIT" -> {
          if (!flat || percent || buy || free) {
            throw invalid("A flat rule needs flatAmountMinor and nothing else.");
          }
        }
        case "BUY_X_GET_Y" -> {
          if (!buy || !free || percent || flat) {
            throw invalid("A buy-x-get-y rule needs buyQtyBase and freeQtyBase and nothing else.");
          }
          if (!product) {
            throw invalid("A buy-x-get-y rule applies to one product.");
          }
        }
        default -> throw invalid("Unknown rule type.");
      }
      Object from = rule.get("valid_from");
      Object to = rule.get("valid_to");
      if (from != null && to != null && String.valueOf(to).compareTo(String.valueOf(from)) < 0) {
        throw invalid("validTo must not be before validFrom.");
      }
    }

    private static ApiException invalid(String detail) {
      return new ApiException(ErrorCode.DISCOUNT_RULE_INVALID, detail);
    }
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.PRICING_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    return doList(params);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.PRICING_READ + "')")
  @Transactional(readOnly = true)
  public Row get(UUID id) {
    return doGet(id);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.PRICING_MANAGE + "')")
  @Transactional
  public Row create(JsonNode body) {
    return doCreate(body);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.PRICING_MANAGE + "')")
  @Transactional
  public Row update(UUID id, @Nullable String ifMatch, JsonNode body) {
    return doUpdate(id, ifMatch, body);
  }

  @PreAuthorize("hasAuthority('" + Permissions.PRICING_MANAGE + "')")
  @Transactional
  public Row archive(UUID id) {
    return doArchive(id);
  }
}
