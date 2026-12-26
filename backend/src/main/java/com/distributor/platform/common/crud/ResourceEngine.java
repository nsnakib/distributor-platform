package com.distributor.platform.common.crud;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Generic list, get, create, update and status change for master-data tables (BE-2.01, BE-2.02).
 * Everything runs inside the caller's transaction, so row-level security limits every statement to
 * the current tenant; the engine never takes a tenant id from the request.
 *
 * <p>Permission checks belong to the application service that calls the engine.
 */
@Component
public class ResourceEngine {

  private static final Set<String> COMMON_PARAMS =
      Set.of("limit", "cursor", "sort", "q", "includeArchived", "status");
  private static final Pattern CONSTRAINT = Pattern.compile("constraint \"([^\"]+)\"");

  /** A row as loaded: json-keyed values plus system columns. */
  public record Loaded(UUID id, long version, Map<String, @Nullable Object> values) {}

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;
  private final AuditWriter audit;

  public ResourceEngine(JdbcClient jdbc, JsonMapper json, KeysetCursor cursors, AuditWriter audit) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
    this.audit = audit;
  }

  // ---------------------------------------------------------------- list / get

  @Transactional(readOnly = true)
  public Page<ObjectNode> list(
      ResourceSpec spec,
      ResourceHooks hooks,
      Map<String, String> params,
      CurrentUser caller,
      @Nullable Where fixed) {
    Set<String> allowed = new LinkedHashSet<>(COMMON_PARAMS);
    allowed.addAll(spec.filters().keySet());
    allowed.addAll(spec.customFilters());
    List<FieldError> unknown = new ArrayList<>();
    for (String name : params.keySet()) {
      if (!allowed.contains(name)) {
        unknown.add(FieldError.atParameter(name, "UNKNOWN_FIELD", "This filter does not exist."));
      }
    }
    if (!unknown.isEmpty()) {
      throw ApiException.validation(unknown.toArray(FieldError[]::new));
    }
    int limit =
        Limits.pageSize(
            params.containsKey("limit") ? parseInt(params.get("limit"), "limit") : null);
    Where where = new Where();
    if (fixed != null) {
      where.merge(fixed);
    }
    Where scope = hooks.scope(caller);
    if (scope != null) {
      where.merge(scope);
    }
    applyStatusFilter(spec, params, where);
    for (ResourceSpec.Filter filter : spec.filters().values()) {
      String raw = params.get(filter.json());
      if (raw != null) {
        where.and(filter.column() + " = ?", convertFilter(filter, raw));
      }
    }
    for (String custom : spec.customFilters()) {
      String raw = params.get(custom);
      if (raw != null && !hooks.customFilter(custom, raw, where, caller)) {
        throw ApiException.validation(FieldError.atParameter(custom, "INVALID_FORMAT", null));
      }
    }
    String q = params.get("q");
    if (q != null && !q.isBlank() && !spec.searchColumns().isEmpty()) {
      String pattern =
          "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
      String placeholder = where.param(pattern);
      List<String> ors = new ArrayList<>();
      for (String column : spec.searchColumns()) {
        ors.add(column + "::text ILIKE " + placeholder);
      }
      where.and(String.join(" OR ", ors));
    }
    List<Sort> sorts = parseSort(spec, params.get("sort"));
    String fingerprint = fingerprint(params, sorts);
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position position = cursors.decode(cursor, fingerprint, sorts.size());
      where.and(keysetCondition(sorts, position, where));
    }
    StringBuilder sql =
        new StringBuilder("SELECT ").append(selectList(spec)).append(" FROM ").append(spec.table());
    sql.append(" WHERE ").append(where.sql()).append(" ORDER BY ");
    for (Sort sort : sorts) {
      sql.append(sort.column()).append(sort.desc() ? " DESC, " : " ASC, ");
    }
    sql.append("id ")
        .append(sorts.get(0).desc() ? "DESC" : "ASC")
        .append(" LIMIT ")
        .append(limit + 1);
    List<Loaded> rows =
        new ArrayList<>(
            jdbc.sql(sql.toString())
                .params(where.params())
                .query((rs, i) -> load(spec, rs))
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      Loaded last = rows.get(rows.size() - 1);
      List<String> keys = new ArrayList<>();
      for (Sort sort : sorts) {
        keys.add(String.valueOf(last.values().get(sort.json())));
      }
      next = cursors.encode(keys, last.id(), fingerprint);
    }
    return new Page<>(rows.stream().map(r -> toNode(spec, r)).toList(), next);
  }

  @Transactional(readOnly = true)
  public Row get(
      ResourceSpec spec, ResourceHooks hooks, UUID id, CurrentUser caller, @Nullable Where fixed) {
    return toRow(spec, find(spec, hooks, id, caller, fixed, false));
  }

  // ---------------------------------------------------------------- create

  @Transactional(propagation = Propagation.MANDATORY)
  public Row create(
      ResourceSpec spec,
      ResourceHooks hooks,
      JsonNode body,
      CurrentUser caller,
      Map<String, @Nullable Object> presets) {
    Map<String, @Nullable Object> columns = parse(spec, body, true);
    columns.putAll(presets);
    hooks.beforeCreate(columns, caller);
    UUID id = Ids.newId();
    List<String> names = new ArrayList<>(List.of("id", "tenant_id", "created_by", "updated_by"));
    Map<String, @Nullable Object> params = new LinkedHashMap<>();
    params.put("id", id);
    params.put("tenant_id", TenantContext.requireTenantId());
    params.put("created_by", caller.id());
    params.put("updated_by", caller.id());
    for (Map.Entry<String, @Nullable Object> e : columns.entrySet()) {
      names.add(e.getKey());
      params.put(e.getKey(), e.getValue());
    }
    StringBuilder values = new StringBuilder();
    for (String name : names) {
      if (!values.isEmpty()) {
        values.append(", ");
      }
      values.append(valueExpression(spec, name));
    }
    try {
      jdbc.sql(
              "INSERT INTO "
                  + spec.table()
                  + " ("
                  + String.join(", ", names)
                  + ") VALUES ("
                  + values
                  + ")")
          .params(params)
          .update();
    } catch (DuplicateKeyException e) {
      throw duplicate(spec, e);
    }
    hooks.afterCreate(id, columns, caller);
    Loaded created = find(spec, ResourceHooks.NONE, id, caller, null, false);
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        spec.name() + ".created",
        spec.name(),
        id,
        null,
        auditValues(spec, created.values()),
        null,
        null);
    return toRow(spec, created);
  }

  // ---------------------------------------------------------------- update

  @Transactional(propagation = Propagation.MANDATORY)
  public Row update(
      ResourceSpec spec,
      ResourceHooks hooks,
      UUID id,
      @Nullable String ifMatch,
      JsonNode body,
      CurrentUser caller,
      @Nullable Where fixed) {
    Loaded current = find(spec, hooks, id, caller, fixed, true);
    ETags.requireMatch(ifMatch, current.version());
    Map<String, @Nullable Object> changes = parse(spec, body, false);
    hooks.beforeUpdate(id, current.values(), changes, caller);
    changes
        .keySet()
        .removeIf(column ->
            isSpecColumn(spec, column)
                && sameValue(spec, current.values(), column, changes.get(column)));
    if (changes.isEmpty()) {
      return toRow(spec, current);
    }
    StringBuilder set =
        new StringBuilder("updated_at = now(), updated_by = :actor, version = version + 1");
    Map<String, @Nullable Object> params = new LinkedHashMap<>(changes);
    params.put("actor", caller.id());
    params.put("id", id);
    for (String column : changes.keySet()) {
      set.append(", ").append(column).append(" = ").append(valueExpression(spec, column));
    }
    try {
      jdbc.sql("UPDATE " + spec.table() + " SET " + set + " WHERE id = :id")
          .params(params)
          .update();
    } catch (DuplicateKeyException e) {
      throw duplicate(spec, e);
    }
    Loaded updated = find(spec, ResourceHooks.NONE, id, caller, null, false);
    Map<String, @Nullable Object> before = new LinkedHashMap<>();
    Map<String, @Nullable Object> after = new LinkedHashMap<>();
    for (String column : changes.keySet()) {
      String jsonName = jsonNameOf(spec, column);
      before.put(jsonName, current.values().get(jsonName));
      after.put(jsonName, updated.values().get(jsonName));
    }
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        spec.name() + ".updated",
        spec.name(),
        id,
        before,
        after,
        null,
        null);
    return toRow(spec, updated);
  }

  // ---------------------------------------------------------------- status changes

  /**
   * Moves a row to another status. Repeating a change that already happened returns the row
   * unchanged. A row not in one of the "from" statuses is refused (RESOURCE_ARCHIVED if archived).
   */
  @Transactional(propagation = Propagation.MANDATORY)
  public Row transition(
      ResourceSpec spec,
      ResourceHooks hooks,
      UUID id,
      String action,
      Set<String> from,
      String to,
      CurrentUser caller,
      @Nullable Where fixed) {
    Loaded current = find(spec, hooks, id, caller, fixed, true);
    String status = String.valueOf(current.values().get("status"));
    if (status.equals(to)) {
      return toRow(spec, current);
    }
    if (!from.contains(status)) {
      throw new ApiException(
          status.equals("ARCHIVED") ? ErrorCode.RESOURCE_ARCHIVED : ErrorCode.CONFLICT_DUPLICATE);
    }
    hooks.beforeTransition(action, id, current.values(), caller);
    jdbc.sql(
            "UPDATE "
                + spec.table()
                + " SET status = :to, updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("to", to)
        .param("actor", caller.id())
        .param("id", id)
        .update();
    Loaded updated = find(spec, ResourceHooks.NONE, id, caller, null, false);
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        spec.name() + "." + action,
        spec.name(),
        id,
        Map.of("status", status),
        Map.of("status", to),
        null,
        null);
    return toRow(spec, updated);
  }

  // ---------------------------------------------------------------- helpers shared with services

  /** Loads one row or throws NOT_FOUND; optionally locking it for update. */
  public Loaded find(
      ResourceSpec spec,
      ResourceHooks hooks,
      UUID id,
      CurrentUser caller,
      @Nullable Where fixed,
      boolean lock) {
    Where where = new Where();
    where.and("id = ?", id);
    if (fixed != null) {
      where.merge(fixed);
    }
    Where scope = hooks.scope(caller);
    if (scope != null) {
      where.merge(scope);
    }
    return jdbc.sql(
            "SELECT "
                + selectList(spec)
                + " FROM "
                + spec.table()
                + " WHERE "
                + where.sql()
                + (lock ? " FOR UPDATE" : ""))
        .params(where.params())
        .query((rs, i) -> load(spec, rs))
        .optional()
        .orElseThrow(ApiException::notFound);
  }

  public Row toRow(ResourceSpec spec, Loaded loaded) {
    return new Row(loaded.id(), loaded.version(), toNode(spec, loaded));
  }

  // ---------------------------------------------------------------- internals: reading

  private static String selectList(ResourceSpec spec) {
    List<String> columns = new ArrayList<>(List.of("id", "created_at", "updated_at", "version"));
    for (Field field : spec.fields()) {
      columns.add(field.column());
    }
    return String.join(", ", columns);
  }

  private Loaded load(ResourceSpec spec, ResultSet rs) throws SQLException {
    Map<String, @Nullable Object> values = new LinkedHashMap<>();
    UUID id = Objects.requireNonNull(rs.getObject("id", UUID.class));
    values.put("id", id);
    for (Field field : spec.fields()) {
      values.put(field.json(), read(rs, field));
    }
    values.put(
        "createdAt",
        Objects.requireNonNull(rs.getObject("created_at", OffsetDateTime.class)).toInstant());
    values.put(
        "updatedAt",
        Objects.requireNonNull(rs.getObject("updated_at", OffsetDateTime.class)).toInstant());
    long version = rs.getLong("version");
    values.put("version", version);
    return new Loaded(id, version, values);
  }

  private static @Nullable Object read(ResultSet rs, Field field) throws SQLException {
    String c = field.column();
    return switch (field.type()) {
      case STRING, ENUM -> rs.getString(c);
      case INT -> rs.getObject(c, Integer.class);
      case LONG -> rs.getObject(c, Long.class);
      case BOOLEAN -> rs.getObject(c, Boolean.class);
      case DATE -> rs.getObject(c, LocalDate.class);
      case UUID -> rs.getObject(c, UUID.class);
      case INT_ARRAY -> {
        java.sql.Array array = rs.getArray(c);
        List<Integer> out = new ArrayList<>();
        if (array != null) {
          for (Object o : (Object[]) array.getArray()) {
            out.add(((Number) o).intValue());
          }
        }
        yield out;
      }
    };
  }

  private ObjectNode toNode(ResourceSpec spec, Loaded loaded) {
    ObjectNode node = json.createObjectNode();
    node.put("id", loaded.id().toString());
    for (Field field : spec.fields()) {
      put(node, field.json(), loaded.values().get(field.json()));
    }
    put(node, "createdAt", loaded.values().get("createdAt"));
    put(node, "updatedAt", loaded.values().get("updatedAt"));
    node.put("version", loaded.version());
    return node;
  }

  private void put(ObjectNode node, String name, @Nullable Object value) {
    switch (value) {
      case null -> node.putNull(name);
      case Integer i -> node.put(name, i);
      case Long l -> node.put(name, l);
      case Boolean b -> node.put(name, b);
      case List<?> list -> {
        var array = node.putArray(name);
        list.forEach(o -> array.add(((Number) Objects.requireNonNull(o)).intValue()));
      }
      default -> node.put(name, value.toString());
    }
  }

  // ---------------------------------------------------------------- internals: filters and sorting

  private record Sort(String json, String column, String sqlType, boolean desc) {}

  private static List<Sort> parseSort(ResourceSpec spec, @Nullable String raw) {
    String text = raw == null || raw.isBlank() ? "-createdAt" : raw;
    List<Sort> sorts = new ArrayList<>();
    for (String part : text.split(",", -1)) {
      boolean desc = part.startsWith("-");
      String name = desc ? part.substring(1) : part;
      ResourceSpec.SortKey key = spec.sorts().get(name);
      if (key == null) {
        throw ApiException.withData(
            ErrorCode.INVALID_SORT_FIELD,
            Map.of("field", name, "allowed", List.copyOf(spec.sorts().keySet())));
      }
      if (sorts.stream().noneMatch(s -> s.json().equals(name))) {
        sorts.add(new Sort(key.json(), key.column(), key.sqlType(), desc));
      }
    }
    return sorts;
  }

  private static String fingerprint(Map<String, String> params, List<Sort> sorts) {
    Map<String, String> filters = new TreeMap<>(params);
    filters.remove("cursor");
    filters.remove("limit");
    filters.remove("sort");
    StringBuilder sort = new StringBuilder();
    sorts.forEach(s -> sort.append(s.desc() ? "-" : "+").append(s.json()));
    return filters + "|" + sort;
  }

  private static String keysetCondition(
      List<Sort> sorts, KeysetCursor.Position position, Where where) {
    List<String> terms = new ArrayList<>();
    int n = sorts.size();
    for (int i = 0; i <= n; i++) {
      List<String> parts = new ArrayList<>();
      for (int j = 0; j < i; j++) {
        parts.add(equalTo(sorts, position, j, where));
      }
      boolean desc = i < n ? sorts.get(i).desc() : sorts.get(0).desc();
      String column = i < n ? sorts.get(i).column() : "id";
      String type = i < n ? sorts.get(i).sqlType() : "uuid";
      String value = i < n ? position.keys().get(i) : position.id().toString();
      parts.add(
          column + (desc ? " < " : " > ") + "CAST(" + where.param(value) + " AS " + type + ")");
      terms.add("(" + String.join(" AND ", parts) + ")");
    }
    return String.join(" OR ", terms);
  }

  private static String equalTo(
      List<Sort> sorts, KeysetCursor.Position position, int index, Where where) {
    return sorts.get(index).column()
        + " = CAST("
        + where.param(position.keys().get(index))
        + " AS "
        + sorts.get(index).sqlType()
        + ")";
  }

  private static void applyStatusFilter(
      ResourceSpec spec, Map<String, String> params, Where where) {
    Field status = spec.status();
    if (status == null) {
      return;
    }
    String raw = params.get("status");
    if (raw != null && !raw.isBlank()) {
      List<String> wanted = new ArrayList<>();
      for (String s : raw.split(",", -1)) {
        String v = s.trim().toUpperCase(Locale.ROOT);
        if (!status.allowed().contains(v)) {
          throw ApiException.validation(
              FieldError.atParameter("status", "INVALID_FORMAT", "Unknown status " + s));
        }
        wanted.add(v);
      }
      where.and("status IN (" + where.param(wanted) + ")");
    } else if (!"true".equalsIgnoreCase(params.get("includeArchived"))) {
      where.and("status <> 'ARCHIVED'");
    }
  }

  private static Object convertFilter(ResourceSpec.Filter filter, String raw) {
    try {
      return switch (filter.type()) {
        case UUID -> UUID.fromString(raw);
        case INT -> Integer.valueOf(raw);
        case LONG -> Long.valueOf(raw);
        case BOOLEAN -> Boolean.valueOf(raw);
        case DATE -> LocalDate.parse(raw);
        default -> raw;
      };
    } catch (IllegalArgumentException | DateTimeParseException e) {
      throw ApiException.validation(FieldError.atParameter(filter.json(), "INVALID_FORMAT", null));
    }
  }

  private static int parseInt(@Nullable String raw, String name) {
    try {
      return Integer.parseInt(Objects.requireNonNull(raw));
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter(name, "INVALID_FORMAT", null));
    }
  }

  // ---------------------------------------------------------------- internals: writing

  private static String valueExpression(ResourceSpec spec, String column) {
    for (Field field : spec.fields()) {
      if (field.column().equals(column) && field.type() == FieldType.INT_ARRAY) {
        return "CAST(:" + column + " AS smallint[])";
      }
    }
    return ":" + column;
  }

  /** Columns a hook sets on its own (not fields of the spec) are always written. */
  private static boolean isSpecColumn(ResourceSpec spec, String column) {
    return spec.fields().stream().anyMatch(f -> f.column().equals(column));
  }

  private static String jsonNameOf(ResourceSpec spec, String column) {
    return spec.fields().stream()
        .filter(f -> f.column().equals(column))
        .map(Field::json)
        .findFirst()
        .orElse(column);
  }

  private static boolean sameValue(
      ResourceSpec spec,
      Map<String, @Nullable Object> current,
      String column,
      @Nullable Object proposed) {
    Object now = current.get(jsonNameOf(spec, column));
    if (now instanceof List<?> list && proposed instanceof String text) {
      return text.equals("{" + String.join(",", list.stream().map(String::valueOf).toList()) + "}");
    }
    return Objects.equals(now, proposed);
  }

  private static Map<String, @Nullable Object> auditValues(
      ResourceSpec spec, Map<String, @Nullable Object> values) {
    Map<String, @Nullable Object> out = new LinkedHashMap<>();
    for (Field field : spec.fields()) {
      out.put(field.json(), values.get(field.json()));
    }
    return out;
  }

  private static ApiException duplicate(ResourceSpec spec, DuplicateKeyException e) {
    String message = String.valueOf(e.getMostSpecificCause().getMessage());
    Matcher m = CONSTRAINT.matcher(message);
    String field = "value";
    if (m.find()) {
      String constraint = m.group(1);
      for (Field f : spec.fields()) {
        String tail = constraint.substring(constraint.lastIndexOf('_') + 1);
        if (constraint.endsWith("_" + f.column())
            || constraint.contains("_" + f.column() + "_")
            || f.column().startsWith(tail + "_")) {
          field = f.json();
        }
      }
    }
    return ApiException.withData(ErrorCode.CONFLICT_DUPLICATE, Map.of("field", field));
  }

  /** Validates a create or merge-patch body against the spec; returns column-keyed values. */
  public Map<String, @Nullable Object> parse(ResourceSpec spec, JsonNode body, boolean create) {
    List<FieldError> errors = new ArrayList<>();
    Map<String, @Nullable Object> out = new LinkedHashMap<>();
    if (!body.isObject()) {
      throw ApiException.validation(
          FieldError.atPointer("", "INVALID_FORMAT", "Send a JSON object."));
    }
    Map<String, Field> byJson = new LinkedHashMap<>();
    spec.fields().forEach(f -> byJson.put(f.json(), f));
    for (String name : body.propertyNames()) {
      Field field = byJson.get(name);
      boolean writable =
          field != null && (create ? field.writableOnCreate() : field.writableOnUpdate());
      if (!writable) {
        errors.add(
            FieldError.atPointer("/" + name, "UNKNOWN_PROPERTY", "This property is not allowed."));
      }
    }
    for (Field field : spec.fields()) {
      boolean writable = create ? field.writableOnCreate() : field.writableOnUpdate();
      if (!writable) {
        continue;
      }
      String pointer = "/" + field.json();
      JsonNode node = body.get(field.json());
      if (node == null) {
        if (create && field.isRequired()) {
          errors.add(FieldError.atPointer(pointer, "REQUIRED", null));
        }
        continue;
      }
      if (node.isNull()) {
        if (field.isNullable()) {
          out.put(field.column(), null);
        } else {
          errors.add(FieldError.atPointer(pointer, "REQUIRED", null));
        }
        continue;
      }
      Object value = convert(field, node, pointer, errors);
      if (value == NULL_STRING) {
        out.put(field.column(), null);
      } else if (value != null) {
        out.put(field.column(), value);
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    checkReferences(spec, out);
    return out;
  }

  private static final Object NULL_STRING = new Object();

  private @Nullable Object convert(
      Field field, JsonNode node, String pointer, List<FieldError> errors) {
    switch (field.type()) {
      case STRING -> {
        if (!node.isString()) {
          errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", "Must be text."));
          return null;
        }
        String text = node.asString().strip();
        if (text.isEmpty()) {
          if (field.isNullable()) {
            return NULL_STRING;
          }
          errors.add(FieldError.atPointer(pointer, "REQUIRED", null));
          return null;
        }
        if (field.max() != null && text.length() > field.max()) {
          errors.add(FieldError.atPointer(pointer, "MAX_LENGTH", null));
          return null;
        }
        if (field.min() != null && text.length() < field.min()) {
          errors.add(FieldError.atPointer(pointer, "REQUIRED", null));
          return null;
        }
        if (field.pattern() != null && !field.pattern().matcher(text).matches()) {
          errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", null));
          return null;
        }
        return text;
      }
      case ENUM -> {
        if (!node.isString() || !field.allowed().contains(node.asString())) {
          errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", "One of " + field.allowed()));
          return null;
        }
        return node.asString();
      }
      case INT, LONG -> {
        if (!node.isIntegralNumber()
            || (field.type() == FieldType.INT && !node.canConvertToInt())) {
          errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", "Must be a whole number."));
          return null;
        }
        long v = node.longValue();
        if (field.min() != null && v < field.min()) {
          errors.add(FieldError.atPointer(pointer, "MIN_VALUE", null));
          return null;
        }
        if (field.max() != null && v > field.max()) {
          errors.add(FieldError.atPointer(pointer, "MAX_VALUE", null));
          return null;
        }
        return field.type() == FieldType.INT ? (Object) (int) v : (Object) v;
      }
      case BOOLEAN -> {
        if (!node.isBoolean()) {
          errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", "Must be true or false."));
          return null;
        }
        return node.booleanValue();
      }
      case DATE -> {
        try {
          return LocalDate.parse(node.asString());
        } catch (DateTimeParseException e) {
          errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", "Use YYYY-MM-DD."));
          return null;
        }
      }
      case UUID -> {
        try {
          return UUID.fromString(node.asString());
        } catch (IllegalArgumentException e) {
          errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", "Must be a UUID."));
          return null;
        }
      }
      case INT_ARRAY -> {
        if (!node.isArray()) {
          errors.add(FieldError.atPointer(pointer, "INVALID_FORMAT", "Must be a list of numbers."));
          return null;
        }
        Set<Integer> values = new java.util.TreeSet<>();
        for (JsonNode item : node) {
          if (!item.isIntegralNumber()
              || !item.canConvertToInt()
              || (field.min() != null && item.intValue() < field.min())
              || (field.max() != null && item.intValue() > field.max())) {
            errors.add(
                FieldError.atPointer(
                    pointer,
                    "INVALID_FORMAT",
                    "Numbers from " + field.min() + " to " + field.max()));
            return null;
          }
          values.add(item.intValue());
        }
        return "{" + String.join(",", values.stream().map(String::valueOf).toList()) + "}";
      }
    }
    return null;
  }

  /** Every referenced id must be a live row of the tenant (RLS hides other tenants' rows). */
  private void checkReferences(ResourceSpec spec, Map<String, @Nullable Object> columns) {
    for (Field field : spec.fields()) {
      Object value = columns.get(field.column());
      if (field.refTable() == null || value == null) {
        continue;
      }
      String status =
          jdbc.sql("SELECT status FROM " + field.refTable() + " WHERE id = :id")
              .param("id", value)
              .query(String.class)
              .optional()
              .orElse(null);
      if (status == null) {
        throw ApiException.validation(
            FieldError.atPointer(
                "/" + field.json(), "INVALID_REFERENCE", "This item does not exist."));
      }
      if (status.equals("ARCHIVED")) {
        throw ApiException.withData(ErrorCode.RESOURCE_ARCHIVED, Map.of("field", field.json()));
      }
    }
  }
}
