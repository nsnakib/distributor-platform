package com.distributor.platform.common.crud;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/**
 * Declarative description of a master-data resource: table, fields, filters, sortable fields and
 * search columns. The engine turns it into list, get, create, update and status changes.
 */
public final class ResourceSpec {

  /** A sortable output field: its column and the SQL type its cursor values are cast to. */
  public record SortKey(String json, String column, String sqlType) {}

  /** A plain equality filter on a column. */
  public record Filter(String json, String column, FieldType type) {}

  private final String name;
  private final String table;
  private final List<Field> fields;
  private final Map<String, SortKey> sorts = new LinkedHashMap<>();
  private final Map<String, Filter> filters = new LinkedHashMap<>();
  private final List<String> customFilters = new ArrayList<>();
  private final List<String> searchColumns = new ArrayList<>();
  private final @Nullable Field status;

  private ResourceSpec(String name, String table, List<Field> fields) {
    this.name = name;
    this.table = table;
    this.fields = List.copyOf(fields);
    this.status = fields.stream().filter(f -> f.json().equals("status")).findFirst().orElse(null);
    sorts.put("createdAt", new SortKey("createdAt", "created_at", "timestamptz"));
  }

  /** name is the audit entity type, for example "category". */
  public static ResourceSpec of(String name, String table, Field... fields) {
    return new ResourceSpec(name, table, List.of(fields));
  }

  public ResourceSpec sortable(String json, String column, String sqlType) {
    sorts.put(json, new SortKey(json, column, sqlType));
    return this;
  }

  public ResourceSpec filter(String json, String column, FieldType type) {
    filters.put(json, new Filter(json, column, type));
    return this;
  }

  /** A filter the hooks handle themselves. */
  public ResourceSpec customFilter(String json) {
    customFilters.add(json);
    return this;
  }

  public ResourceSpec searchable(String... columns) {
    searchColumns.addAll(List.of(columns));
    return this;
  }

  public String name() {
    return name;
  }

  public String table() {
    return table;
  }

  public List<Field> fields() {
    return fields;
  }

  public Map<String, SortKey> sorts() {
    return sorts;
  }

  public Map<String, Filter> filters() {
    return filters;
  }

  public List<String> customFilters() {
    return customFilters;
  }

  public List<String> searchColumns() {
    return searchColumns;
  }

  public @Nullable Field status() {
    return status;
  }
}
