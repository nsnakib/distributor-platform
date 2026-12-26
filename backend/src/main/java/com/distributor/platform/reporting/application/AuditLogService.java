package com.distributor.platform.reporting.application;

import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Read access to the append-only audit trail (BE-7.03; D13, D63), newest first. */
@Service
public class AuditLogService {

  private static final Set<String> LIST_PARAMS =
      Set.of(
          "entityType",
          "entityId",
          "actorId",
          "action",
          "createdFrom",
          "createdTo",
          "limit",
          "cursor");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;

  public AuditLogService(JdbcClient jdbc, JsonMapper json, KeysetCursor cursors) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
  }

  @PreAuthorize("hasAuthority('audit.read')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    List<FieldError> errors = new ArrayList<>();
    params.keySet().stream()
        .filter(n -> !LIST_PARAMS.contains(n))
        .forEach(n ->
            errors.add(FieldError.atParameter(n, "UNKNOWN_FIELD", "This filter does not exist.")));
    int limit = 0;
    try {
      limit =
          Limits.pageSize(
              params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      errors.add(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
    Where where = new Where().and("a.tenant_id = core.current_tenant_id()");
    text(params, "entityType", "a.entity_type = ?", where);
    text(params, "action", "a.action = ?", where);
    uuid(params, "entityId", "a.entity_id = ?", where, errors);
    uuid(params, "actorId", "a.actor_id = ?", where, errors);
    instant(params, "createdFrom", "a.created_at >= ?", where, errors);
    instant(params, "createdTo", "a.created_at < ?", where, errors);
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    String fingerprint =
        "audit|"
            + params.entrySet().stream()
                .filter(e -> !e.getKey().equals("cursor") && !e.getKey().equals("limit"))
                .sorted(Map.Entry.comparingByKey())
                .map(e -> e.getKey() + "=" + e.getValue())
                .reduce("", (x, y) -> x + y + ";");
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      where.and("a.id < ?", cursors.decode(cursor, fingerprint, 0).id());
    }
    record Row(UUID id, ObjectNode node) {}
    List<Row> rows =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT a.id, a.created_at, a.actor_type, a.actor_id, a.actor_label, u.display_name, a.action,"
                        + " a.entity_type, a.entity_id, a.before::text AS before, a.after::text AS after, a.reason,"
                        + " a.request_id FROM core.audit_log a LEFT JOIN core.users u ON u.id = a.actor_id WHERE "
                        + where.sql()
                        + " ORDER BY a.id DESC LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> {
                  ObjectNode node = json.createObjectNode();
                  node.put("id", rs.getString("id"));
                  node.put(
                      "createdAt",
                      rs.getObject("created_at", OffsetDateTime.class).toInstant().toString());
                  ObjectNode actor = node.putObject("actor");
                  actor.put("type", rs.getString("actor_type"));
                  put(actor, "id", rs.getString("actor_id"));
                  String name = rs.getString("display_name");
                  put(actor, "name", name != null ? name : rs.getString("actor_label"));
                  node.put("action", rs.getString("action"));
                  node.put("entityType", rs.getString("entity_type"));
                  node.put("entityId", rs.getString("entity_id"));
                  node.set("before", parse(rs.getString("before")));
                  node.set("after", parse(rs.getString("after")));
                  put(node, "reason", rs.getString("reason"));
                  put(node, "requestId", rs.getString("request_id"));
                  return new Row(UUID.fromString(rs.getString("id")), node);
                })
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      next = cursors.encode(List.of(), rows.get(rows.size() - 1).id(), fingerprint);
    }
    return new Page<>(rows.stream().map(Row::node).toList(), next);
  }

  private JsonNode parse(String text) {
    return text == null ? json.nullNode() : json.readTree(text);
  }

  private static void put(ObjectNode node, String name, String value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value);
    }
  }

  private static void text(Map<String, String> params, String name, String clause, Where where) {
    String raw = params.get(name);
    if (raw != null && !raw.isBlank()) {
      where.and(clause, raw);
    }
  }

  private static void uuid(
      Map<String, String> params,
      String name,
      String clause,
      Where where,
      List<FieldError> errors) {
    String raw = params.get(name);
    if (raw == null) {
      return;
    }
    try {
      where.and(clause, UUID.fromString(raw));
    } catch (IllegalArgumentException e) {
      errors.add(FieldError.atParameter(name, "INVALID_FORMAT", "Use an id."));
    }
  }

  private static void instant(
      Map<String, String> params,
      String name,
      String clause,
      Where where,
      List<FieldError> errors) {
    String raw = params.get(name);
    if (raw == null) {
      return;
    }
    try {
      where.and(clause, java.sql.Timestamp.from(Instant.parse(raw)));
    } catch (DateTimeParseException e) {
      errors.add(
          FieldError.atParameter(
              name, "INVALID_FORMAT", "Use a UTC time like 2026-12-01T00:00:00Z."));
    }
  }
}
