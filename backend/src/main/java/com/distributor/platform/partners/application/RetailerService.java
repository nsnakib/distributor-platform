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
import com.distributor.platform.common.phone.Phones;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.DataScopes;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.tenant.PlanLimits;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Page;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Retailers. Sales reps see and manage only retailers on their assigned routes (BE-2.03). The
 * credit limit and price list change only through {@link #setCredit} (audited, separate
 * permission).
 */
@Service
public class RetailerService extends CrudService implements ResourceOperations {

  static final ResourceSpec SPEC =
      ResourceSpec.of(
              "retailer",
              "core.retailers",
              Field.string("code").required().pattern("^[A-Za-z0-9._-]{1,32}$"),
              Field.string("name").required().range(1, 200),
              Field.string("ownerName").nullable().range(1, 200),
              Field.string("phone", "phone_e164").nullable().range(1, 32),
              Field.string("addressLine1").nullable().range(1, 200),
              Field.string("addressLine2").nullable().range(1, 200),
              Field.string("city").nullable().range(1, 100),
              Field.string("regionName").nullable().range(1, 100),
              Field.string("postalCode").nullable().range(1, 20),
              Field.string("countryCode").required().pattern("^[A-Z]{2}$"),
              Field.uuid("routeId", "route_id").required().references("core.routes"),
              Field.string("currency").readOnly(),
              Field.uuid("priceListId", "price_list_id").nullable().readOnly(),
              Field.longValue("creditLimitMinor", "credit_limit_minor").nullable().readOnly(),
              Field.enumeration("status", "status", "ACTIVE", "BLOCKED", "ARCHIVED").readOnly())
          .filter("routeId", "route_id", FieldType.UUID)
          .filter("priceListId", "price_list_id", FieldType.UUID)
          .sortable("code", "code", "text")
          .sortable("name", "name", "text")
          .searchable("name", "code", "phone_e164");

  private static final ResourceSpec CREDIT =
      ResourceSpec.of(
          "retailer",
          "core.retailers",
          Field.longValue("creditLimitMinor", "credit_limit_minor")
              .nullable()
              .atLeast(0)
              .required(),
          Field.uuid("priceListId", "price_list_id")
              .nullable()
              .references("core.price_lists")
              .required());

  private final JdbcClient jdbc;
  private final AuditWriter audit;

  public RetailerService(
      ResourceEngine engine, JdbcClient jdbc, AuditWriter audit, PlanLimits plan) {
    super(engine, SPEC, new Rules(jdbc, plan));
    this.jdbc = jdbc;
    this.audit = audit;
  }

  private record Rules(JdbcClient jdbc, PlanLimits plan) implements ResourceHooks {

    @Override
    public @Nullable Where scope(CurrentUser caller) {
      return DataScopes.ownRoutes(caller, "route_id");
    }

    @Override
    public void beforeCreate(Map<String, @Nullable Object> columns, CurrentUser caller) {
      plan.require(PlanLimits.Resource.RETAILERS, 1);
      normalisePhone(columns);
      requireOwnRoute(columns.get("route_id"), caller);
      columns.put(
          "currency",
          jdbc.sql("SELECT default_currency FROM core.tenants WHERE id = core.current_tenant_id()")
              .query(String.class)
              .single());
    }

    @Override
    public void beforeUpdate(
        UUID id,
        Map<String, @Nullable Object> current,
        Map<String, @Nullable Object> changes,
        CurrentUser caller) {
      normalisePhone(changes);
      if (changes.containsKey("route_id")) {
        requireOwnRoute(changes.get("route_id"), caller);
      }
    }

    private void requireOwnRoute(@Nullable Object route, CurrentUser caller) {
      Where scope = DataScopes.ownRoutes(caller, "id");
      if (scope == null) {
        return;
      }
      boolean visible =
          jdbc.sql(
                  "SELECT EXISTS (SELECT 1 FROM core.routes WHERE id = :id AND "
                      + scope.sql()
                      + ")")
              .param("id", route)
              .params(scope.params())
              .query(Boolean.class)
              .single();
      if (!visible) {
        throw new ApiException(ErrorCode.PERMISSION_DENIED);
      }
    }

    private static void normalisePhone(Map<String, @Nullable Object> columns) {
      Object phone = columns.get("phone_e164");
      if (phone != null) {
        columns.put("phone_e164", Phones.toE164(phone.toString(), "/phone"));
      }
    }
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    return doList(params);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_READ + "')")
  @Transactional(readOnly = true)
  public Row get(UUID id) {
    return doGet(id);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_MANAGE + "')")
  @Transactional
  public Row create(JsonNode body) {
    return doCreate(body);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_MANAGE + "')")
  @Transactional
  public Row update(UUID id, @Nullable String ifMatch, JsonNode body) {
    return doUpdate(id, ifMatch, body);
  }

  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_MANAGE + "')")
  @Transactional
  public Row block(UUID id) {
    return engine.transition(
        SPEC, hooks, id, "blocked", Set.of("ACTIVE"), "BLOCKED", CurrentUsers.require(), null);
  }

  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_MANAGE + "')")
  @Transactional
  public Row unblock(UUID id) {
    return engine.transition(
        SPEC, hooks, id, "unblocked", Set.of("BLOCKED"), "ACTIVE", CurrentUsers.require(), null);
  }

  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_MANAGE + "')")
  @Transactional
  public Row archive(UUID id) {
    return engine.transition(
        SPEC,
        hooks,
        id,
        "archived",
        Set.of("ACTIVE", "BLOCKED"),
        "ARCHIVED",
        CurrentUsers.require(),
        null);
  }

  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_CREDIT_MANAGE + "')")
  @Transactional
  public Row setCredit(UUID id, @Nullable String ifMatch, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    ResourceEngine.Loaded current = engine.find(SPEC, hooks, id, caller, null, true);
    ETags.requireMatch(ifMatch, current.version());
    Map<String, @Nullable Object> columns = engine.parse(CREDIT, body, true);
    Map<String, @Nullable Object> params = new LinkedHashMap<>(columns);
    params.put("id", id);
    params.put("actor", caller.id());
    jdbc.sql(
            "UPDATE core.retailers SET credit_limit_minor = :credit_limit_minor, price_list_id = :price_list_id,"
                + " updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .params(params)
        .update();
    ResourceEngine.Loaded updated = engine.find(SPEC, ResourceHooks.NONE, id, caller, null, false);
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "retailer.credit.updated",
        "retailer",
        id,
        pick(current.values()),
        pick(updated.values()),
        null,
        null);
    return engine.toRow(SPEC, updated);
  }

  private static Map<String, @Nullable Object> pick(Map<String, @Nullable Object> values) {
    Map<String, @Nullable Object> out = new LinkedHashMap<>();
    out.put("creditLimitMinor", values.get("creditLimitMinor"));
    out.put("priceListId", values.get("priceListId"));
    return out;
  }
}
