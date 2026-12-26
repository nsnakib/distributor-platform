package com.distributor.platform.catalogue.application;

import com.distributor.platform.common.crud.CrudService;
import com.distributor.platform.common.crud.Field;
import com.distributor.platform.common.crud.FieldType;
import com.distributor.platform.common.crud.ResourceEngine;
import com.distributor.platform.common.crud.ResourceHooks;
import com.distributor.platform.common.crud.ResourceOperations;
import com.distributor.platform.common.crud.ResourceSpec;
import com.distributor.platform.common.crud.Row;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.Page;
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

/** Products. Creating one also creates its base unit (factor 1). */
@Service
public class ProductService extends CrudService implements ResourceOperations {

  static final ResourceSpec SPEC =
      ResourceSpec.of(
              "product",
              "core.products",
              Field.string("sku").required().range(1, 64),
              Field.string("name").required().range(1, 200),
              Field.string("barcode").nullable().range(1, 64),
              Field.uuid("categoryId", "category_id").required().references("core.categories"),
              Field.string("baseUnit", "base_unit").required().createOnly().pattern("^[A-Z]{1,8}$"),
              Field.string("taxCategory", "tax_category").required().pattern("^[A-Z0-9_]{1,32}$"),
              Field.enumeration("status", "status", "ACTIVE", "INACTIVE", "ARCHIVED").readOnly())
          .filter("categoryId", "category_id", FieldType.UUID)
          .filter("barcode", "barcode", FieldType.STRING)
          .sortable("sku", "sku", "text")
          .sortable("name", "name", "text")
          .searchable("name", "sku");

  private final ProductUnitService units;

  public ProductService(ResourceEngine engine, JdbcClient jdbc, ProductUnitService units) {
    super(engine, SPEC, new Rules(jdbc));
    this.units = units;
  }

  private record Rules(JdbcClient jdbc) implements ResourceHooks {

    @Override
    public void beforeCreate(Map<String, @Nullable Object> columns, CurrentUser caller) {
      requireActiveTaxCategory(columns.get("tax_category"));
    }

    @Override
    public void beforeUpdate(
        UUID id,
        Map<String, @Nullable Object> current,
        Map<String, @Nullable Object> changes,
        CurrentUser caller) {
      if (changes.containsKey("tax_category")) {
        requireActiveTaxCategory(changes.get("tax_category"));
      }
    }

    @Override
    public void afterCreate(UUID id, Map<String, @Nullable Object> columns, CurrentUser caller) {
      jdbc.sql(
              "INSERT INTO core.product_units (id, tenant_id, product_id, unit_name, factor_to_base, is_base, created_by, updated_by)"
                  + " VALUES (:id, :tenant, :product, :unit, 1, true, :actor, :actor)")
          .param("id", Ids.newId())
          .param("tenant", TenantContext.requireTenantId())
          .param("product", id)
          .param("unit", columns.get("base_unit"))
          .param("actor", caller.id())
          .update();
    }

    @Override
    public void beforeTransition(
        String action, UUID id, Map<String, @Nullable Object> current, CurrentUser caller) {
      if (action.equals("restored")) {
        String category =
            jdbc.sql("SELECT status FROM core.categories WHERE id = :id")
                .param("id", current.get("categoryId"))
                .query(String.class)
                .single();
        if (category.equals("ARCHIVED")) {
          throw new ApiException(ErrorCode.RESOURCE_ARCHIVED);
        }
      }
    }

    private void requireActiveTaxCategory(@Nullable Object code) {
      boolean ok =
          jdbc.sql(
                  "SELECT EXISTS (SELECT 1 FROM core.tax_rates WHERE category_code = :code AND status = 'ACTIVE')")
              .param("code", code)
              .query(Boolean.class)
              .single();
      if (!ok) {
        throw ApiException.validation(
            FieldError.atPointer(
                "/taxCategory", "INVALID_REFERENCE", "This tax category does not exist."));
      }
    }
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    return doList(params);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_READ + "')")
  @Transactional(readOnly = true)
  public Row get(UUID id) {
    Row row = doGet(id);
    row.body().putArray("units").addAll(units.list(id));
    return row;
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_MANAGE + "')")
  @Transactional
  public Row create(JsonNode body) {
    Row row = doCreate(body);
    row.body().putArray("units").addAll(units.list(row.id()));
    return row;
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_MANAGE + "')")
  @Transactional
  public Row update(UUID id, @Nullable String ifMatch, JsonNode body) {
    Row row = doUpdate(id, ifMatch, body);
    row.body().putArray("units").addAll(units.list(id));
    return row;
  }

  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_MANAGE + "')")
  @Transactional
  public Row archive(UUID id) {
    return engine.transition(
        SPEC,
        hooks,
        id,
        "archived",
        Set.of("ACTIVE", "INACTIVE"),
        "ARCHIVED",
        CurrentUsers.require(),
        null);
  }

  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_MANAGE + "')")
  @Transactional
  public Row restore(UUID id) {
    return doRestore(id);
  }
}
