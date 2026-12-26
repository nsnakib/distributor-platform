package com.distributor.platform.imports.application;

import com.distributor.platform.catalogue.application.CategoryService;
import com.distributor.platform.catalogue.application.ProductService;
import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.CrudService;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.partners.application.RetailerService;
import com.distributor.platform.partners.application.RouteService;
import com.distributor.platform.receivables.application.ReceivableLedger;
import com.distributor.platform.stock.application.StockService;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Applies one CSV row: builds the API body and creates the row through the same engine as the API.
 */
@Component
class ImportRows {

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final CategoryService categories;
  private final ProductService products;
  private final RouteService routes;
  private final RetailerService retailers;
  private final StockService stock;
  private final ReceivableLedger ledger;

  ImportRows(
      JdbcClient jdbc,
      JsonMapper json,
      CategoryService categories,
      ProductService products,
      RouteService routes,
      RetailerService retailers,
      StockService stock,
      ReceivableLedger ledger) {
    this.jdbc = jdbc;
    this.json = json;
    this.categories = categories;
    this.products = products;
    this.routes = routes;
    this.retailers = retailers;
    this.stock = stock;
    this.ledger = ledger;
  }

  /** Throws an ApiException whose field errors name CSV columns. */
  void apply(
      ImportType type,
      Map<String, String> cells,
      CurrentUser caller,
      Set<UUID> touchedLists,
      UUID jobId,
      @Nullable UUID warehouseId) {
    if (type == ImportType.PRICE_LISTS) {
      priceListRow(cells, touchedLists, caller);
      return;
    }
    if (type == ImportType.OPENING_STOCK) {
      openingStockRow(cells, caller, jobId, warehouseId);
      return;
    }
    if (type == ImportType.OPENING_BALANCES) {
      openingBalanceRow(cells, caller, jobId);
      return;
    }
    List<FieldError> errors = new ArrayList<>();
    ObjectNode body = json.createObjectNode();
    for (ImportType.Column column : type.columns()) {
      String raw = cells.getOrDefault(column.csv(), "").trim();
      if (raw.isEmpty()) {
        continue;
      }
      switch (column.kind()) {
        case TEXT -> body.put(column.json(), raw);
        case INT -> {
          try {
            body.put(column.json(), Long.parseLong(raw));
          } catch (NumberFormatException e) {
            errors.add(error(column, "INVALID_FORMAT", "Use a whole number."));
          }
        }
        case INT_LIST -> {
          try {
            var array = body.putArray(column.json());
            for (String part : raw.split("[;|]", -1)) {
              array.add(Integer.parseInt(part.trim()));
            }
          } catch (NumberFormatException e) {
            errors.add(error(column, "INVALID_FORMAT", "Use numbers separated by ;"));
          }
        }
        case LOOKUP -> {
          UUID id = lookup(column, raw);
          if (id == null) {
            errors.add(error(column, "INVALID_REFERENCE", "No active row with code " + raw + "."));
          } else {
            body.put(column.json(), id.toString());
          }
        }
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    CrudService target =
        switch (type) {
          case CATEGORIES -> categories;
          case PRODUCTS -> products;
          case ROUTES -> routes;
          case RETAILERS -> retailers;
          case PRICE_LISTS, OPENING_STOCK, OPENING_BALANCES -> throw new IllegalStateException();
        };
    try {
      target.importCreate(body, caller);
    } catch (ApiException e) {
      throw translate(type, e);
    }
  }

  private static FieldError error(ImportType.Column column, String code, String detail) {
    return FieldError.atPointer("/" + column.csv(), code, detail);
  }

  private static ApiException translate(ImportType type, ApiException e) {
    if (e.errors().isEmpty()) {
      Object field = e.data().get("field");
      if (field != null) {
        for (ImportType.Column column : type.columns()) {
          if (column.json().equals(field.toString())) {
            return ApiException.validation(
                FieldError.atPointer("/" + column.csv(), e.code().name(), null));
          }
        }
      }
      return e;
    }
    List<FieldError> mapped = new ArrayList<>();
    for (FieldError error : e.errors()) {
      String pointer = error.pointer();
      String csv = pointer == null ? null : pointer.replaceFirst("^/", "");
      for (ImportType.Column column : type.columns()) {
        if (csv != null && column.json().equals(csv)) {
          csv = column.csv();
        }
      }
      mapped.add(
          csv == null ? error : FieldError.atPointer("/" + csv, error.code(), error.detail()));
    }
    return ApiException.validation(mapped.toArray(FieldError[]::new));
  }

  private @Nullable UUID lookup(ImportType.Column column, String code) {
    return jdbc.sql(
            "SELECT id FROM "
                + column.table()
                + " WHERE "
                + column.codeColumn()
                + " = :code AND status <> 'ARCHIVED'")
        .param("code", code)
        .query((rs, n) -> UUID.fromString(rs.getString(1)))
        .optional()
        .orElse(null);
  }

  private void priceListRow(Map<String, String> cells, Set<UUID> touchedLists, CurrentUser caller) {
    String listCode = cells.getOrDefault("price_list_code", "").trim();
    String sku = cells.getOrDefault("sku", "").trim();
    String unit = cells.getOrDefault("unit_name", "").trim();
    String price = cells.getOrDefault("price_minor", "").trim();
    List<FieldError> errors = new ArrayList<>();
    UUID list = null;
    UUID product = null;
    UUID unitId = null;
    long minor = 0;
    if (listCode.isEmpty()) {
      errors.add(FieldError.atPointer("/price_list_code", "REQUIRED", null));
    } else {
      list =
          single("SELECT id FROM core.price_lists WHERE code = :v AND status = 'ACTIVE'", listCode);
      if (list == null) {
        errors.add(
            FieldError.atPointer(
                "/price_list_code", "INVALID_REFERENCE", "No active price list " + listCode + "."));
      }
    }
    if (sku.isEmpty()) {
      errors.add(FieldError.atPointer("/sku", "REQUIRED", null));
    } else {
      product = single("SELECT id FROM core.products WHERE sku = :v AND status = 'ACTIVE'", sku);
      if (product == null) {
        errors.add(
            FieldError.atPointer(
                "/sku", "INVALID_REFERENCE", "No active product with SKU " + sku + "."));
      }
    }
    if (product != null) {
      if (unit.isEmpty()) {
        errors.add(FieldError.atPointer("/unit_name", "REQUIRED", null));
      } else {
        unitId =
            jdbc.sql(
                    "SELECT id FROM core.product_units WHERE product_id = :p AND unit_name = :u AND status = 'ACTIVE'")
                .param("p", product)
                .param("u", unit)
                .query((rs, n) -> UUID.fromString(rs.getString(1)))
                .optional()
                .orElse(null);
        if (unitId == null) {
          errors.add(
              FieldError.atPointer(
                  "/unit_name", "INVALID_REFERENCE", "The product has no unit " + unit + "."));
        }
      }
    }
    try {
      minor = Long.parseLong(price);
      if (minor < 0) {
        errors.add(FieldError.atPointer("/price_minor", "MIN_VALUE", null));
      }
    } catch (NumberFormatException e) {
      errors.add(
          FieldError.atPointer(
              "/price_minor",
              price.isEmpty() ? "REQUIRED" : "INVALID_FORMAT",
              "Use a whole number of minor units."));
    }
    if (!errors.isEmpty() || list == null || product == null || unitId == null) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    jdbc.sql(
            "INSERT INTO core.price_list_items (id, tenant_id, price_list_id, product_id, unit_id, price_minor,"
                + " created_by, updated_by) VALUES (:id, :tenant, :list, :product, :unit, :price, :actor, :actor)"
                + " ON CONFLICT ON CONSTRAINT uq_price_list_items DO UPDATE SET price_minor = EXCLUDED.price_minor,"
                + " updated_at = now(), updated_by = EXCLUDED.updated_by, version = core.price_list_items.version + 1"
                + " WHERE core.price_list_items.price_minor <> EXCLUDED.price_minor")
        .param("id", Ids.newId())
        .param("tenant", TenantContext.requireTenantId())
        .param("list", list)
        .param("product", product)
        .param("unit", unitId)
        .param("price", minor)
        .param("actor", caller.id())
        .update();
    touchedLists.add(list);
  }

  private void openingStockRow(
      Map<String, String> cells, CurrentUser caller, UUID jobId, @Nullable UUID warehouseId) {
    if (warehouseId == null) {
      throw new IllegalStateException("opening stock job without a warehouse");
    }
    String sku = cells.getOrDefault("sku", "").trim();
    String unit = cells.getOrDefault("unit_name", "").trim();
    String quantity = cells.getOrDefault("quantity", "").trim();
    List<FieldError> errors = new ArrayList<>();
    UUID product = null;
    long factor = 0;
    if (sku.isEmpty()) {
      errors.add(FieldError.atPointer("/sku", "REQUIRED", null));
    } else {
      product = single("SELECT id FROM core.products WHERE sku = :v AND status = 'ACTIVE'", sku);
      if (product == null) {
        errors.add(
            FieldError.atPointer(
                "/sku", "INVALID_REFERENCE", "No active product with SKU " + sku + "."));
      }
    }
    if (product != null) {
      if (unit.isEmpty()) {
        errors.add(FieldError.atPointer("/unit_name", "REQUIRED", null));
      } else {
        Long found =
            jdbc.sql(
                    "SELECT factor_to_base FROM core.product_units WHERE product_id = :p AND unit_name = :u AND status = 'ACTIVE'")
                .param("p", product)
                .param("u", unit)
                .query(Long.class)
                .optional()
                .orElse(null);
        if (found == null) {
          errors.add(
              FieldError.atPointer(
                  "/unit_name", "INVALID_REFERENCE", "The product has no unit " + unit + "."));
        } else {
          factor = found;
        }
      }
    }
    long qty = 0;
    try {
      qty = Long.parseLong(quantity);
      if (qty <= 0) {
        errors.add(FieldError.atPointer("/quantity", "MIN_VALUE", "Use a number above zero."));
      }
    } catch (NumberFormatException e) {
      errors.add(
          FieldError.atPointer(
              "/quantity",
              quantity.isEmpty() ? "REQUIRED" : "INVALID_FORMAT",
              "Use a whole number."));
    }
    if (errors.isEmpty() && product != null) {
      boolean applied =
          jdbc.sql(
                  "SELECT EXISTS (SELECT 1 FROM core.stock_movements WHERE warehouse_id = :w AND product_id = :p"
                      + " AND movement_type = 'OPENING_BALANCE')")
              .param("w", warehouseId)
              .param("p", product)
              .query(Boolean.class)
              .single();
      if (applied) {
        errors.add(
            FieldError.atPointer(
                "/sku",
                ErrorCode.OPENING_IMPORT_ALREADY_APPLIED.name(),
                "This product already has opening stock in the warehouse."));
      }
    }
    if (!errors.isEmpty() || product == null) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    stock.openingBalance(
        warehouseId,
        product,
        Math.multiplyExact(qty, factor),
        new StockService.Ref("IMPORT_JOB", jobId),
        AuditWriter.Actor.user(caller.id()));
  }

  private void openingBalanceRow(Map<String, String> cells, CurrentUser caller, UUID jobId) {
    String code = cells.getOrDefault("retailer_code", "").trim();
    String amount = cells.getOrDefault("amount_minor", "").trim();
    String date = cells.getOrDefault("effective_date", "").trim();
    List<FieldError> errors = new ArrayList<>();
    UUID retailer = null;
    if (code.isEmpty()) {
      errors.add(FieldError.atPointer("/retailer_code", "REQUIRED", null));
    } else {
      retailer =
          single("SELECT id FROM core.retailers WHERE code = :v AND status <> 'ARCHIVED'", code);
      if (retailer == null) {
        errors.add(
            FieldError.atPointer(
                "/retailer_code", "INVALID_REFERENCE", "No retailer with code " + code + "."));
      }
    }
    long minor = 0;
    try {
      minor = Long.parseLong(amount);
      if (minor == 0) {
        errors.add(
            FieldError.atPointer(
                "/amount_minor", "INVALID_VALUE", "Use a signed amount that is not zero."));
      }
    } catch (NumberFormatException e) {
      errors.add(
          FieldError.atPointer(
              "/amount_minor",
              amount.isEmpty() ? "REQUIRED" : "INVALID_FORMAT",
              "Use a signed whole number of minor units."));
    }
    LocalDate effective = null;
    try {
      effective = LocalDate.parse(date);
    } catch (DateTimeParseException e) {
      errors.add(
          FieldError.atPointer(
              "/effective_date",
              date.isEmpty() ? "REQUIRED" : "INVALID_FORMAT",
              "Use a date like 2026-12-31."));
    }
    if (errors.isEmpty() && retailer != null && ledger.hasOpeningBalance(retailer)) {
      errors.add(
          FieldError.atPointer(
              "/retailer_code",
              ErrorCode.OPENING_IMPORT_ALREADY_APPLIED.name(),
              "This retailer already has an opening balance."));
    }
    if (!errors.isEmpty() || retailer == null || effective == null) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    ledger.post(
        new ReceivableLedger.Entry(
            retailer, "OPENING_BALANCE", minor, effective, null, "IMPORT_JOB", jobId, null, null),
        AuditWriter.Actor.user(caller.id()));
  }

  private @Nullable UUID single(String sql, String value) {
    return jdbc.sql(sql)
        .param("v", value)
        .query((rs, n) -> UUID.fromString(rs.getString(1)))
        .optional()
        .orElse(null);
  }
}
