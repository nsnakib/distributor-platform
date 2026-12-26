package com.distributor.platform.catalogue.application;

import com.distributor.platform.common.crud.CrudService;
import com.distributor.platform.common.crud.Field;
import com.distributor.platform.common.crud.ResourceEngine;
import com.distributor.platform.common.crud.ResourceHooks;
import com.distributor.platform.common.crud.ResourceOperations;
import com.distributor.platform.common.crud.ResourceSpec;
import com.distributor.platform.common.crud.Row;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.tenant.PlanLimits;
import com.distributor.platform.common.web.Page;
import java.time.DateTimeException;
import java.time.ZoneId;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Warehouses of the tenant. */
@Service
public class WarehouseService extends CrudService implements ResourceOperations {

  static final ResourceSpec SPEC =
      ResourceSpec.of(
              "warehouse",
              "core.warehouses",
              Field.string("code").required().pattern("^[A-Za-z0-9._-]{1,32}$"),
              Field.string("name").required().range(1, 200),
              Field.string("addressLine1").nullable().range(1, 200),
              Field.string("addressLine2").nullable().range(1, 200),
              Field.string("city").nullable().range(1, 100),
              Field.string("regionName").nullable().range(1, 100),
              Field.string("postalCode").nullable().range(1, 20),
              Field.string("countryCode").required().pattern("^[A-Z]{2}$"),
              Field.string("timeZone").required().range(1, 64),
              Field.enumeration("status", "status", "ACTIVE", "ARCHIVED").readOnly())
          .sortable("code", "code", "text")
          .sortable("name", "name", "text")
          .searchable("code", "name", "city");

  public WarehouseService(ResourceEngine engine, JdbcClient jdbc, PlanLimits plan) {
    super(engine, SPEC, new Rules(jdbc, plan));
  }

  private record Rules(JdbcClient jdbc, PlanLimits plan) implements ResourceHooks {

    @Override
    public void beforeCreate(Map<String, @Nullable Object> columns, CurrentUser caller) {
      checkZone(columns);
      plan.require(PlanLimits.Resource.WAREHOUSES, 1);
    }

    @Override
    public void beforeUpdate(
        UUID id,
        Map<String, @Nullable Object> current,
        Map<String, @Nullable Object> changes,
        CurrentUser caller) {
      checkZone(changes);
    }

    private static void checkZone(Map<String, @Nullable Object> columns) {
      Object zone = columns.get("time_zone");
      if (zone != null) {
        try {
          ZoneId.of(zone.toString());
        } catch (DateTimeException e) {
          throw ApiException.validation(
              FieldError.atPointer("/timeZone", "INVALID_FORMAT", "Unknown time zone."));
        }
      }
    }

    @Override
    public void beforeTransition(
        String action, UUID id, Map<String, @Nullable Object> current, CurrentUser caller) {
      if (action.equals("archived")) {
        boolean stock =
            jdbc.sql(
                    "SELECT EXISTS (SELECT 1 FROM core.stock_balances WHERE warehouse_id = :id AND on_hand > 0)")
                .param("id", id)
                .query(Boolean.class)
                .single();
        if (stock) {
          throw new ApiException(ErrorCode.WAREHOUSE_HAS_STOCK);
        }
      }
    }
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.WAREHOUSES_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    return doList(params);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.WAREHOUSES_READ + "')")
  @Transactional(readOnly = true)
  public Row get(UUID id) {
    return doGet(id);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.WAREHOUSES_MANAGE + "')")
  @Transactional
  public Row create(JsonNode body) {
    return doCreate(body);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.WAREHOUSES_MANAGE + "')")
  @Transactional
  public Row update(UUID id, @Nullable String ifMatch, JsonNode body) {
    return doUpdate(id, ifMatch, body);
  }

  @PreAuthorize("hasAuthority('" + Permissions.WAREHOUSES_MANAGE + "')")
  @Transactional
  public Row archive(UUID id) {
    return doArchive(id);
  }

  @PreAuthorize("hasAuthority('" + Permissions.WAREHOUSES_MANAGE + "')")
  @Transactional
  public Row restore(UUID id) {
    return doRestore(id);
  }
}
