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
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.web.Page;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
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

/** Tax rates per tax category (D34, D70). */
@Service
public class TaxRateService extends CrudService implements ResourceOperations {

  static final ResourceSpec SPEC =
      ResourceSpec.of(
              "tax_rate",
              "core.tax_rates",
              Field.string("categoryCode", "category_code")
                  .required()
                  .createOnly()
                  .pattern("^[A-Z0-9_]{1,32}$"),
              Field.string("name", "name").required().range(1, 100),
              Field.integer("rateBps", "rate_bp").required().range(0, 10000),
              Field.date("validFrom", "valid_from").readOnly(),
              Field.enumeration("status", "status", "ACTIVE", "ARCHIVED").readOnly())
          .sortable("categoryCode", "category_code", "text")
          .sortable("name", "name", "text")
          .searchable("category_code", "name");

  public TaxRateService(ResourceEngine engine, JdbcClient jdbc, Clock clock) {
    super(engine, SPEC, new Rules(jdbc, clock));
  }

  private record Rules(JdbcClient jdbc, Clock clock) implements ResourceHooks {

    @Override
    public void beforeUpdate(
        UUID id,
        Map<String, @Nullable Object> current,
        Map<String, @Nullable Object> changes,
        CurrentUser caller) {
      Object rate = changes.get("rate_bp");
      if (rate != null && !rate.equals(current.get("rateBps"))) {
        changes.put("valid_from", LocalDate.now(clock.withZone(ZoneOffset.UTC)));
      }
    }

    @Override
    public void beforeTransition(
        String action, UUID id, Map<String, @Nullable Object> current, CurrentUser caller) {
      boolean used =
          jdbc.sql(
                  "SELECT EXISTS (SELECT 1 FROM core.products WHERE tax_category = :code AND status <> 'ARCHIVED')")
              .param("code", current.get("categoryCode"))
              .query(Boolean.class)
              .single();
      if (used) {
        throw new ApiException(ErrorCode.TAX_RATE_IN_USE);
      }
    }
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.SETTINGS_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    return doList(params);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.SETTINGS_READ + "')")
  @Transactional(readOnly = true)
  public Row get(UUID id) {
    return doGet(id);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.SETTINGS_MANAGE + "')")
  @Transactional
  public Row create(JsonNode body) {
    return doCreate(body);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.SETTINGS_MANAGE + "')")
  @Transactional
  public Row update(UUID id, @Nullable String ifMatch, JsonNode body) {
    return doUpdate(id, ifMatch, body);
  }

  @PreAuthorize("hasAuthority('" + Permissions.SETTINGS_MANAGE + "')")
  @Transactional
  public Row archive(UUID id) {
    return engine.transition(
        SPEC,
        hooks,
        id,
        "archived",
        Set.of("ACTIVE"),
        "ARCHIVED",
        com.distributor.platform.common.security.CurrentUsers.require(),
        null);
  }
}
