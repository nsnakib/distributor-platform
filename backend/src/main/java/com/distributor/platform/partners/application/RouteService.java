package com.distributor.platform.partners.application;

import com.distributor.platform.common.audit.AuditWriter;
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
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.DataScopes;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.Page;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Delivery routes and the sales reps assigned to them. */
@Service
public class RouteService extends CrudService implements ResourceOperations {

  static final ResourceSpec SPEC =
      ResourceSpec.of(
              "route",
              "core.routes",
              Field.string("code").required().pattern("^[A-Za-z0-9._-]{1,32}$"),
              Field.string("name").required().range(1, 200),
              Field.uuid("warehouseId", "warehouse_id").required().references("core.warehouses"),
              Field.of("visitWeekdays", "visit_weekdays", FieldType.INT_ARRAY).range(1, 7),
              Field.enumeration("status", "status", "ACTIVE", "ARCHIVED").readOnly())
          .filter("warehouseId", "warehouse_id", FieldType.UUID)
          .customFilter("visitDay")
          .customFilter("assigneeId")
          .sortable("code", "code", "text")
          .sortable("name", "name", "text")
          .searchable("code", "name");

  private final JdbcClient jdbc;
  private final AuditWriter audit;
  private final JsonMapper json;

  public RouteService(ResourceEngine engine, JdbcClient jdbc, AuditWriter audit, JsonMapper json) {
    super(engine, SPEC, new Rules(jdbc));
    this.jdbc = jdbc;
    this.audit = audit;
    this.json = json;
  }

  private record Rules(JdbcClient jdbc) implements ResourceHooks {

    @Override
    public boolean customFilter(String name, String value, Where where, CurrentUser caller) {
      try {
        if (name.equals("visitDay")) {
          where.and("CAST(? AS smallint) = ANY(visit_weekdays)", Integer.valueOf(value));
          return true;
        }
        UUID user = value.equals("me") ? caller.id() : UUID.fromString(value);
        where.and(
            "id IN (SELECT route_id FROM core.route_assignments WHERE user_id = ? AND valid_to IS NULL)",
            user);
        return true;
      } catch (IllegalArgumentException e) {
        return false;
      }
    }

    @Override
    public @Nullable Where scope(CurrentUser caller) {
      return DataScopes.ownRoutes(caller, "id");
    }

    @Override
    public void beforeTransition(
        String action, UUID id, Map<String, @Nullable Object> current, CurrentUser caller) {
      if (action.equals("archived")) {
        boolean used =
            jdbc.sql(
                    "SELECT EXISTS (SELECT 1 FROM core.retailers WHERE route_id = :id AND status <> 'ARCHIVED')")
                .param("id", id)
                .query(Boolean.class)
                .single();
        if (used) {
          throw new ApiException(ErrorCode.ROUTE_IN_USE);
        }
      } else {
        String warehouse =
            jdbc.sql("SELECT status FROM core.warehouses WHERE id = :id")
                .param("id", current.get("warehouseId"))
                .query(String.class)
                .single();
        if (warehouse.equals("ARCHIVED")) {
          throw new ApiException(ErrorCode.RESOURCE_ARCHIVED);
        }
      }
    }
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.ROUTES_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    return doList(params);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.ROUTES_READ + "')")
  @Transactional(readOnly = true)
  public Row get(UUID id) {
    return doGet(id);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.ROUTES_MANAGE + "')")
  @Transactional
  public Row create(JsonNode body) {
    return doCreate(body);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.ROUTES_MANAGE + "')")
  @Transactional
  public Row update(UUID id, @Nullable String ifMatch, JsonNode body) {
    return doUpdate(id, ifMatch, body);
  }

  @PreAuthorize("hasAuthority('" + Permissions.ROUTES_MANAGE + "')")
  @Transactional
  public Row archive(UUID id) {
    return doArchive(id);
  }

  @PreAuthorize("hasAuthority('" + Permissions.ROUTES_MANAGE + "')")
  @Transactional
  public Row restore(UUID id) {
    return doRestore(id);
  }

  // ------------------------------------------------------------------ assignments

  @PreAuthorize("hasAuthority('" + Permissions.ROUTES_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode assignments(UUID routeId) {
    engine.find(SPEC, hooks, routeId, CurrentUsers.require(), null, false);
    return assignmentList(routeId);
  }

  @PreAuthorize("hasAuthority('" + Permissions.ROUTES_MANAGE + "')")
  @Transactional
  public ObjectNode replaceAssignments(UUID routeId, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    engine.find(SPEC, hooks, routeId, caller, null, true);
    Set<UUID> wanted = parseUserIds(body);
    for (UUID user : wanted) {
      boolean eligible =
          jdbc.sql(
                  "SELECT EXISTS (SELECT 1 FROM core.users u JOIN core.user_roles r ON r.user_id = u.id AND r.role = 'SALES_REP'"
                      + " WHERE u.id = :id AND u.user_type = 'STAFF' AND u.status = 'ACTIVE')")
              .param("id", user)
              .query(Boolean.class)
              .single();
      if (!eligible) {
        throw ApiException.validation(
            FieldError.atPointer(
                "/userIds", "INVALID_REFERENCE", "Only active sales reps can be assigned."));
      }
    }
    Set<UUID> current =
        new LinkedHashSet<>(
            jdbc.sql(
                    "SELECT user_id FROM core.route_assignments WHERE route_id = :r AND valid_to IS NULL")
                .param("r", routeId)
                .query((rs, i) -> Objects.requireNonNull(rs.getObject(1, UUID.class)))
                .list());
    LocalDate today = LocalDate.now(java.time.Clock.systemUTC().withZone(ZoneOffset.UTC));
    for (UUID user : current) {
      if (!wanted.contains(user)) {
        jdbc.sql(
                "UPDATE core.route_assignments SET valid_to = GREATEST(valid_from, :today), updated_at = now(), updated_by = :actor, version = version + 1"
                    + " WHERE route_id = :r AND user_id = :u AND valid_to IS NULL")
            .param("today", today)
            .param("actor", caller.id())
            .param("r", routeId)
            .param("u", user)
            .update();
      }
    }
    for (UUID user : wanted) {
      if (!current.contains(user)) {
        jdbc.sql(
                "INSERT INTO core.route_assignments (id, tenant_id, route_id, user_id, valid_from, created_by, updated_by)"
                    + " VALUES (:id, :t, :r, :u, :today, :actor, :actor)")
            .param("id", Ids.newId())
            .param("t", TenantContext.requireTenantId())
            .param("r", routeId)
            .param("u", user)
            .param("today", today)
            .param("actor", caller.id())
            .update();
      }
    }
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "route.assignments.replaced",
        "route",
        routeId,
        Map.of("userIds", new ArrayList<>(current)),
        Map.of("userIds", new ArrayList<>(wanted)),
        null,
        null);
    return assignmentList(routeId);
  }

  private Set<UUID> parseUserIds(JsonNode body) {
    if (!body.isObject()
        || body.propertyNames().size() != 1
        || !body.has("userIds")
        || !body.get("userIds").isArray()) {
      throw ApiException.validation(
          FieldError.atPointer("/userIds", "REQUIRED", "Send {\"userIds\": [...]}."));
    }
    Set<UUID> ids = new LinkedHashSet<>();
    for (JsonNode node : body.get("userIds")) {
      try {
        ids.add(UUID.fromString(node.asString()));
      } catch (IllegalArgumentException e) {
        throw ApiException.validation(
            FieldError.atPointer("/userIds", "INVALID_FORMAT", "Must be UUIDs."));
      }
    }
    if (ids.size() > 100) {
      throw ApiException.validation(FieldError.atPointer("/userIds", "MAX_VALUE", null));
    }
    return ids;
  }

  private ObjectNode assignmentList(UUID routeId) {
    ObjectNode out = json.createObjectNode();
    var items = out.putArray("items");
    jdbc.sql(
            "SELECT a.user_id, u.display_name, a.valid_from FROM core.route_assignments a JOIN core.users u ON u.id = a.user_id"
                + " WHERE a.route_id = :r AND a.valid_to IS NULL ORDER BY u.display_name, a.user_id")
        .param("r", routeId)
        .query((rs, i) -> {
          ObjectNode n = json.createObjectNode();
          n.put("userId", Objects.requireNonNull(rs.getObject("user_id", UUID.class)).toString());
          n.put("displayName", rs.getString("display_name"));
          n.put(
              "validFrom",
              Objects.requireNonNull(rs.getObject("valid_from", LocalDate.class)).toString());
          return n;
        })
        .list()
        .forEach(items::add);
    return out;
  }

  /** Whether a sales rep (or anyone) may use this route: true for users who see all routes. */
  public boolean routeVisibleTo(CurrentUser caller, UUID routeId) {
    Where scope = DataScopes.ownRoutes(caller, "id");
    if (scope == null) {
      return true;
    }
    return jdbc.sql(
            "SELECT EXISTS (SELECT 1 FROM core.routes WHERE id = :id AND " + scope.sql() + ")")
        .param("id", routeId)
        .params(scope.params())
        .query(Boolean.class)
        .single();
  }

  /** For tests and callers that need the set of editable weekday numbers. */
  static List<Integer> weekdays() {
    return List.of(1, 2, 3, 4, 5, 6, 7);
  }
}
