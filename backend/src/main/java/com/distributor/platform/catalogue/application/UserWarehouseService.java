package com.distributor.platform.catalogue.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.tenant.TenantContext;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

/** Warehouses a staff user works in (scopes Warehouse staff and managers, D60). */
@Service
public class UserWarehouseService {

  private final JdbcClient jdbc;
  private final AuditWriter audit;

  public UserWarehouseService(JdbcClient jdbc, AuditWriter audit) {
    this.jdbc = jdbc;
    this.audit = audit;
  }

  @PreAuthorize("hasAuthority('" + Permissions.USERS_READ + "')")
  @Transactional(readOnly = true)
  public List<UUID> get(UUID userId) {
    requireStaff(userId);
    return ids(userId);
  }

  @PreAuthorize("hasAuthority('" + Permissions.USERS_MANAGE + "')")
  @Transactional
  public List<UUID> replace(UUID userId, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    requireStaff(userId);
    JsonNode array = body.path("warehouseIds");
    if (!body.isObject() || !array.isArray()) {
      throw ApiException.validation(FieldError.atPointer("/warehouseIds", "REQUIRED", null));
    }
    if (array.size() > 100) {
      throw ApiException.validation(FieldError.atPointer("/warehouseIds", "MAX_LENGTH", null));
    }
    Set<UUID> wanted = new LinkedHashSet<>();
    List<FieldError> errors = new ArrayList<>();
    for (int i = 0; i < array.size(); i++) {
      try {
        if (!wanted.add(UUID.fromString(array.get(i).asString()))) {
          errors.add(FieldError.atPointer("/warehouseIds/" + i, "CONFLICT_DUPLICATE", null));
        }
      } catch (IllegalArgumentException e) {
        errors.add(FieldError.atPointer("/warehouseIds/" + i, "INVALID_FORMAT", null));
      }
    }
    body.propertyNames().stream()
        .filter(name -> !name.equals("warehouseIds"))
        .forEach(name -> errors.add(FieldError.atPointer("/" + name, "UNKNOWN_PROPERTY", null)));
    if (errors.isEmpty() && !wanted.isEmpty()) {
      List<UUID> valid =
          jdbc.sql("SELECT id FROM core.warehouses WHERE id = ANY (:ids) AND status = 'ACTIVE'")
              .param("ids", wanted.toArray(UUID[]::new))
              .query((rs, n) -> UUID.fromString(rs.getString(1)))
              .list();
      int i = 0;
      for (UUID id : wanted) {
        if (!valid.contains(id)) {
          errors.add(FieldError.atPointer("/warehouseIds/" + i, "INVALID_REFERENCE", null));
        }
        i++;
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    List<UUID> before = ids(userId);
    jdbc.sql("DELETE FROM core.user_warehouses WHERE user_id = :user")
        .param("user", userId)
        .update();
    UUID tenant = TenantContext.requireTenantId();
    for (UUID warehouse : wanted) {
      jdbc.sql(
              "INSERT INTO core.user_warehouses (tenant_id, user_id, warehouse_id) VALUES (:t, :u, :w)")
          .param("t", tenant)
          .param("u", userId)
          .param("w", warehouse)
          .update();
    }
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "user.warehouses_replaced",
        "user",
        userId,
        Map.of("warehouseIds", before.stream().map(UUID::toString).toList()),
        Map.of("warehouseIds", wanted.stream().map(UUID::toString).toList()),
        null,
        null);
    return ids(userId);
  }

  private List<UUID> ids(UUID userId) {
    return jdbc.sql(
            "SELECT warehouse_id FROM core.user_warehouses WHERE user_id = :u ORDER BY warehouse_id")
        .param("u", userId)
        .query((rs, n) -> UUID.fromString(rs.getString(1)))
        .list();
  }

  private void requireStaff(UUID userId) {
    boolean staff =
        jdbc.sql("SELECT EXISTS (SELECT 1 FROM core.users WHERE id = :id AND user_type = 'STAFF')")
            .param("id", userId)
            .query(Boolean.class)
            .single();
    if (!staff) {
      throw ApiException.notFound();
    }
  }
}
