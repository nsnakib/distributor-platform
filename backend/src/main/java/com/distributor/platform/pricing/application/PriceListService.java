package com.distributor.platform.pricing.application;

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
import com.distributor.platform.common.web.Page;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Price lists. Exactly one list is the default: the first list becomes it, marking another as
 * default demotes the old one, and the default cannot be unset (only replaced).
 */
@Service
public class PriceListService extends CrudService implements ResourceOperations {

  static final ResourceSpec SPEC =
      ResourceSpec.of(
              "price_list",
              "core.price_lists",
              Field.string("code").required().pattern("^[A-Za-z0-9._-]{1,32}$"),
              Field.string("name").required().range(1, 200),
              Field.string("currency").readOnly(),
              Field.bool("isDefault", "is_default"),
              Field.enumeration("status", "status", "ACTIVE", "ARCHIVED").readOnly())
          .sortable("code", "code", "text")
          .sortable("name", "name", "text")
          .searchable("code", "name");

  public PriceListService(ResourceEngine engine, JdbcClient jdbc) {
    super(engine, SPEC, new Rules(jdbc));
  }

  private record Rules(JdbcClient jdbc) implements ResourceHooks {

    @Override
    public void beforeCreate(Map<String, @Nullable Object> columns, CurrentUser caller) {
      columns.put(
          "currency",
          jdbc.sql("SELECT default_currency FROM core.tenants WHERE id = core.current_tenant_id()")
              .query(String.class)
              .single());
      boolean any =
          jdbc.sql("SELECT EXISTS (SELECT 1 FROM core.price_lists WHERE is_default)")
              .query(Boolean.class)
              .single();
      boolean wanted = Boolean.TRUE.equals(columns.get("is_default"));
      if (!any) {
        columns.put("is_default", true);
      } else if (wanted) {
        demoteDefault(null);
      } else {
        columns.put("is_default", false);
      }
    }

    @Override
    public void beforeUpdate(
        UUID id,
        Map<String, @Nullable Object> current,
        Map<String, @Nullable Object> changes,
        CurrentUser caller) {
      if (!changes.containsKey("is_default")) {
        return;
      }
      boolean now = Boolean.TRUE.equals(current.get("isDefault"));
      boolean wanted = Boolean.TRUE.equals(changes.get("is_default"));
      if (now && !wanted) {
        throw ApiException.validation(
            FieldError.atPointer(
                "/isDefault", "INVALID_FORMAT", "Mark another price list as the default instead."));
      }
      if (!now && wanted) {
        demoteDefault(id);
      }
    }

    private void demoteDefault(@Nullable UUID except) {
      jdbc.sql(
              "UPDATE core.price_lists SET is_default = false, updated_at = now(), version = version + 1"
                  + " WHERE is_default AND (CAST(:except AS uuid) IS NULL OR id <> CAST(:except AS uuid))")
          .param("except", except)
          .update();
    }

    @Override
    public void beforeTransition(
        String action, UUID id, Map<String, @Nullable Object> current, CurrentUser caller) {
      if (!action.equals("archived")) {
        return;
      }
      boolean used =
          Boolean.TRUE.equals(current.get("isDefault"))
              || jdbc.sql(
                      "SELECT EXISTS (SELECT 1 FROM core.retailers WHERE price_list_id = :id AND status <> 'ARCHIVED')"
                          + " OR EXISTS (SELECT 1 FROM core.discount_rules WHERE price_list_id = :id AND status <> 'ARCHIVED')")
                  .param("id", id)
                  .query(Boolean.class)
                  .single();
      if (used) {
        throw new ApiException(ErrorCode.PRICE_LIST_IN_USE);
      }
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

  @PreAuthorize("hasAuthority('" + Permissions.PRICING_MANAGE + "')")
  @Transactional
  public Row restore(UUID id) {
    return doRestore(id);
  }
}
