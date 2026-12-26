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

/** Product categories, two levels deep. */
@Service
public class CategoryService extends CrudService implements ResourceOperations {

  static final ResourceSpec SPEC =
      ResourceSpec.of(
              "category",
              "core.categories",
              Field.string("code", "code").required().pattern("^[A-Za-z0-9._-]{1,32}$"),
              Field.string("name", "name").required().range(1, 200),
              Field.uuid("parentId", "parent_id").nullable().references("core.categories"),
              Field.integer("level", "level").readOnly(),
              Field.integer("sortOrder", "sort_order").range(0, 100000),
              Field.enumeration("status", "status", "ACTIVE", "ARCHIVED").readOnly())
          .filter("parentId", "parent_id", FieldType.UUID)
          .filter("level", "level", FieldType.INT)
          .sortable("code", "code", "text")
          .sortable("name", "name", "text")
          .sortable("sortOrder", "sort_order", "integer")
          .searchable("code", "name");

  public CategoryService(ResourceEngine engine, JdbcClient jdbc) {
    super(engine, SPEC, new Rules(jdbc));
  }

  private record Rules(JdbcClient jdbc) implements ResourceHooks {

    @Override
    public void beforeCreate(Map<String, @Nullable Object> columns, CurrentUser caller) {
      Object parent = columns.get("parent_id");
      if (parent == null) {
        columns.put("level", 1);
        return;
      }
      Integer level =
          jdbc.sql("SELECT level FROM core.categories WHERE id = :id")
              .param("id", parent)
              .query(Integer.class)
              .single();
      if (level != 1) {
        throw new ApiException(ErrorCode.CATEGORY_DEPTH_EXCEEDED);
      }
      columns.put("level", 2);
      columns.put("parent_level", 1);
    }

    @Override
    public void beforeUpdate(
        UUID id,
        Map<String, @Nullable Object> current,
        Map<String, @Nullable Object> changes,
        CurrentUser caller) {
      if (!changes.containsKey("parent_id")) {
        return;
      }
      Object parent = changes.get("parent_id");
      if (parent == null) {
        changes.put("level", 1);
        changes.put("parent_level", null);
        return;
      }
      if (parent.toString().equals(String.valueOf(current.get("parentId")))) {
        return;
      }
      if (id.toString().equals(parent.toString())) {
        throw new ApiException(ErrorCode.CATEGORY_DEPTH_EXCEEDED);
      }
      Integer level =
          jdbc.sql("SELECT level FROM core.categories WHERE id = :id")
              .param("id", parent)
              .query(Integer.class)
              .single();
      boolean hasChildren =
          jdbc.sql("SELECT EXISTS (SELECT 1 FROM core.categories WHERE parent_id = :id)")
              .param("id", id)
              .query(Boolean.class)
              .single();
      if (level != 1 || hasChildren) {
        throw new ApiException(ErrorCode.CATEGORY_DEPTH_EXCEEDED);
      }
      changes.put("level", 2);
      changes.put("parent_level", 1);
    }

    @Override
    public void beforeTransition(
        String action, UUID id, Map<String, @Nullable Object> current, CurrentUser caller) {
      if (action.equals("archived")) {
        boolean used =
            jdbc.sql(
                    "SELECT EXISTS (SELECT 1 FROM core.products WHERE category_id = :id AND status <> 'ARCHIVED')"
                        + " OR EXISTS (SELECT 1 FROM core.categories WHERE parent_id = :id AND status <> 'ARCHIVED')")
                .param("id", id)
                .query(Boolean.class)
                .single();
        if (used) {
          throw new ApiException(ErrorCode.CATEGORY_IN_USE);
        }
      } else if (current.get("parentId") != null) {
        String parentStatus =
            jdbc.sql("SELECT status FROM core.categories WHERE id = :id")
                .param("id", current.get("parentId"))
                .query(String.class)
                .single();
        if (parentStatus.equals("ARCHIVED")) {
          throw new ApiException(ErrorCode.RESOURCE_ARCHIVED);
        }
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
    return doGet(id);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_MANAGE + "')")
  @Transactional
  public Row create(JsonNode body) {
    return doCreate(body);
  }

  @Override
  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_MANAGE + "')")
  @Transactional
  public Row update(UUID id, @Nullable String ifMatch, JsonNode body) {
    return doUpdate(id, ifMatch, body);
  }

  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_MANAGE + "')")
  @Transactional
  public Row archive(UUID id) {
    return doArchive(id);
  }

  @PreAuthorize("hasAuthority('" + Permissions.CATALOGUE_MANAGE + "')")
  @Transactional
  public Row restore(UUID id) {
    return doRestore(id);
  }
}
