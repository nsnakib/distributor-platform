package com.distributor.platform.imports.application;

import java.util.List;
import java.util.Locale;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/**
 * The catalogue imports (BE-2.04). Each type names its CSV columns and how they map to the API
 * body.
 */
@SuppressWarnings("ImmutableEnumChecker") // the lists come from List.of and never change
enum ImportType {
  CATEGORIES(
      "categories",
      List.of(
          Column.text("code", "code"),
          Column.text("name", "name"),
          Column.lookup("parent_code", "parentId", "core.categories", "code"),
          Column.integer("sort_order", "sortOrder")),
      List.of("FOOD", "Food and drinks", "", "10")),
  PRODUCTS(
      "products",
      List.of(
          Column.text("sku", "sku"),
          Column.text("name", "name"),
          Column.text("barcode", "barcode"),
          Column.lookup("category_code", "categoryId", "core.categories", "code"),
          Column.text("base_unit", "baseUnit"),
          Column.text("tax_category", "taxCategory")),
      List.of("RICE-5KG", "Rice 5 kg", "8901234567890", "FOOD", "PC", "STANDARD")),
  RETAILERS(
      "retailers",
      List.of(
          Column.text("code", "code"),
          Column.text("name", "name"),
          Column.text("owner_name", "ownerName"),
          Column.text("phone", "phone"),
          Column.text("address_line1", "addressLine1"),
          Column.text("address_line2", "addressLine2"),
          Column.text("city", "city"),
          Column.text("region_name", "regionName"),
          Column.text("postal_code", "postalCode"),
          Column.text("country_code", "countryCode"),
          Column.lookup("route_code", "routeId", "core.routes", "code")),
      List.of(
          "R-001",
          "Rahim Store",
          "Rahim",
          "+8801711000010",
          "12 Market Rd",
          "",
          "Dhaka",
          "",
          "1205",
          "BD",
          "DHK-1")),
  ROUTES(
      "routes",
      List.of(
          Column.text("code", "code"),
          Column.text("name", "name"),
          Column.lookup("warehouse_code", "warehouseId", "core.warehouses", "code"),
          Column.integerList("visit_weekdays", "visitWeekdays")),
      List.of("DHK-1", "Dhaka north", "MAIN", "1;3;5")),
  PRICE_LISTS(
      "price-lists",
      List.of(
          Column.text("price_list_code", "priceListCode"),
          Column.text("sku", "sku"),
          Column.text("unit_name", "unitName"),
          Column.integer("price_minor", "priceMinor")),
      List.of("RETAIL", "RICE-5KG", "PC", "45000")),
  OPENING_STOCK(
      "opening-stock",
      List.of(
          Column.text("sku", "sku"),
          Column.text("unit_name", "unitName"),
          Column.integer("quantity", "quantity")),
      List.of("RICE-5KG", "PC", "500")),
  OPENING_BALANCES(
      "opening-balances",
      List.of(
          Column.text("retailer_code", "retailerCode"),
          Column.integer("amount_minor", "amountMinor"),
          Column.text("effective_date", "effectiveDate")),
      List.of("R-001", "150000", "2026-12-31"));

  /** How a CSV cell becomes a JSON value. */
  enum Kind {
    TEXT,
    INT,
    INT_LIST,
    LOOKUP
  }

  record Column(
      String csv, String json, Kind kind, @Nullable String table, @Nullable String codeColumn) {

    static Column text(String csv, String json) {
      return new Column(csv, json, Kind.TEXT, null, null);
    }

    static Column integer(String csv, String json) {
      return new Column(csv, json, Kind.INT, null, null);
    }

    static Column integerList(String csv, String json) {
      return new Column(csv, json, Kind.INT_LIST, null, null);
    }

    static Column lookup(String csv, String json, String table, String codeColumn) {
      return new Column(csv, json, Kind.LOOKUP, table, codeColumn);
    }
  }

  private final String slug;
  private final List<Column> columns;
  private final List<String> example;

  ImportType(String slug, List<Column> columns, List<String> example) {
    this.slug = slug;
    this.columns = columns;
    this.example = example;
  }

  boolean isOpening() {
    return this == OPENING_STOCK || this == OPENING_BALANCES;
  }

  String slug() {
    return slug;
  }

  List<Column> columns() {
    return columns;
  }

  List<String> header() {
    return columns.stream().map(Column::csv).toList();
  }

  List<String> example() {
    return example;
  }

  static Optional<ImportType> fromSlug(String slug) {
    for (ImportType type : values()) {
      if (type.slug.equals(slug.toLowerCase(Locale.ROOT))) {
        return Optional.of(type);
      }
    }
    return Optional.empty();
  }
}
