package com.distributor.platform.catalogue.application;

import com.distributor.platform.common.crud.Field;
import com.distributor.platform.common.crud.ResourceEngine;
import com.distributor.platform.common.crud.ResourceHooks;
import com.distributor.platform.common.crud.ResourceSpec;
import com.distributor.platform.common.crud.Row;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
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
import tools.jackson.databind.node.ObjectNode;

/** Units of a product (CASE = 24 base units). The base unit is created with the product. */
@Service
public class ProductUnitService {

  static final ResourceSpec SPEC =
      ResourceSpec.of(
              "product_unit",
              "core.product_units",
              Field.uuid("productId", "product_id").readOnly(),
              Field.string("unitName", "unit_name").required().pattern("^[A-Z0-9_]{1,16}$"),
              Field.longValue("factorToBase", "factor_to_base").required().atLeast(2),
              Field.bool("isBase", "is_base").readOnly(),
              Field.string("barcode", "barcode").nullable().range(1, 64),
              Field.enumeration("status", "status", "ACTIVE", "ARCHIVED").readOnly())
          .sortable("unitName", "unit_name", "text")
          .sortable("factorToBase", "factor_to_base", "bigint");

  private final ResourceEngine engine;
  private final JdbcClient jdbc;
  private final ResourceHooks rules;

  public ProductUnitService(ResourceEngine engine, JdbcClient jdbc) {
    this.engine = engine;
    this.jdbc = jdbc;
    this.rules = new Rules(jdbc);
  }

  private record Rules(JdbcClient jdbc) implements ResourceHooks {

    @Override
    public void beforeUpdate(
        UUID id,
        Map<String, @Nullable Object> current,
        Map<String, @Nullable Object> changes,
        CurrentUser caller) {
      boolean factor =
          changes.containsKey("factor_to_base")
              && !Objects.equals(changes.get("factor_to_base"), current.get("factorToBase"));
      boolean rename =
          changes.containsKey("unit_name")
              && !Objects.equals(changes.get("unit_name"), current.get("unitName"));
      if (Boolean.TRUE.equals(current.get("isBase")) && (factor || rename)) {
        throw ApiException.validation(
            FieldError.atPointer(
                factor ? "/factorToBase" : "/unitName",
                "INVALID_FORMAT",
                "The base unit cannot be changed."));
      }
      if (factor && used(id)) {
        throw new ApiException(ErrorCode.UNIT_IN_USE);
      }
    }

    @Override
    public void beforeTransition(
        String action, UUID id, Map<String, @Nullable Object> current, CurrentUser caller) {
      if (Boolean.TRUE.equals(current.get("isBase"))) {
        throw ApiException.validation(
            FieldError.atPointer("", "INVALID_FORMAT", "The base unit cannot be archived."));
      }
      if (used(id)) {
        throw new ApiException(ErrorCode.UNIT_IN_USE);
      }
    }

    private boolean used(UUID unitId) {
      return jdbc.sql("SELECT EXISTS (SELECT 1 FROM core.price_list_items WHERE unit_id = :id)")
          .param("id", unitId)
          .query(Boolean.class)
          .single();
    }
  }

  private static Where forProduct(UUID productId) {
    return new Where().and("product_id = ?", productId);
  }

  private void requireProduct(UUID productId) {
    boolean exists =
        jdbc.sql("SELECT EXISTS (SELECT 1 FROM core.products WHERE id = :id)")
            .param("id", productId)
            .query(Boolean.class)
            .single();
    if (!exists) {
      throw ApiException.notFound();
    }
  }

  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_READ + "')")
  @Transactional(readOnly = true)
  public List<ObjectNode> list(UUID productId) {
    requireProduct(productId);
    return engine
        .list(
            SPEC,
            rules,
            Map.of("limit", "200", "sort", "factorToBase"),
            CurrentUsers.require(),
            forProduct(productId))
        .items();
  }

  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_MANAGE + "')")
  @Transactional
  public Row create(UUID productId, JsonNode body) {
    requireProduct(productId);
    return engine.create(
        SPEC, rules, body, CurrentUsers.require(), Map.of("product_id", productId));
  }

  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_MANAGE + "')")
  @Transactional
  public Row update(UUID productId, UUID unitId, @Nullable String ifMatch, JsonNode body) {
    return engine.update(
        SPEC, rules, unitId, ifMatch, body, CurrentUsers.require(), forProduct(productId));
  }

  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_MANAGE + "')")
  @Transactional
  public Row archive(UUID productId, UUID unitId) {
    return engine.transition(
        SPEC,
        rules,
        unitId,
        "archived",
        Set.of("ACTIVE"),
        "ARCHIVED",
        CurrentUsers.require(),
        forProduct(productId));
  }
}
