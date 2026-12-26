package com.distributor.platform.partners.application;

import com.distributor.platform.auth.application.InvitationService;
import com.distributor.platform.auth.application.InvitationView;
import com.distributor.platform.auth.application.SessionService;
import com.distributor.platform.auth.domain.User;
import com.distributor.platform.auth.domain.UserStatus;
import com.distributor.platform.auth.infrastructure.UserRepository;
import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.DataScopes;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.tenant.TenantInfo;
import java.time.Instant;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** A retailer's portal users: listing, SMS invitations and deactivation (API design 6.6). */
@Service
public class RetailerUserService {

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final InvitationService invitations;
  private final UserRepository users;
  private final SessionService sessions;
  private final AuditWriter audit;

  public RetailerUserService(
      JdbcClient jdbc,
      JsonMapper json,
      InvitationService invitations,
      UserRepository users,
      SessionService sessions,
      AuditWriter audit) {
    this.jdbc = jdbc;
    this.json = json;
    this.invitations = invitations;
    this.users = users;
    this.sessions = sessions;
    this.audit = audit;
  }

  /** Active and disabled portal users, then invitations still waiting to be accepted. */
  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode list(UUID retailerId) {
    requireVisible(retailerId);
    ArrayNode items = json.createArrayNode();
    jdbc.sql(
            "SELECT u.id, u.display_name, u.phone_e164, u.status, u.last_login_at, u.created_at FROM core.users u"
                + " JOIN core.retailer_users ru ON ru.user_id = u.id WHERE ru.retailer_id = :r ORDER BY u.created_at, u.id")
        .param("r", retailerId)
        .query((rs, n) -> {
          ObjectNode item = json.createObjectNode();
          item.put("id", rs.getString("id"));
          item.put("name", rs.getString("display_name"));
          nullable(item, "phone", rs.getString("phone_e164"));
          item.put("status", rs.getString("status"));
          instant(
              item, "lastLoginAt", rs.getObject("last_login_at", java.time.OffsetDateTime.class));
          instant(item, "createdAt", rs.getObject("created_at", java.time.OffsetDateTime.class));
          return item;
        })
        .list()
        .forEach(items::add);
    jdbc.sql(
            "SELECT id, display_name, phone_e164, created_at FROM core.invitations WHERE retailer_id = :r"
                + " AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at, id")
        .param("r", retailerId)
        .query((rs, n) -> {
          ObjectNode item = json.createObjectNode();
          item.put("id", rs.getString("id"));
          item.put("name", rs.getString("display_name"));
          nullable(item, "phone", rs.getString("phone_e164"));
          item.put("status", "INVITED");
          item.putNull("lastLoginAt");
          instant(item, "createdAt", rs.getObject("created_at", java.time.OffsetDateTime.class));
          return item;
        })
        .list()
        .forEach(items::add);
    ObjectNode out = json.createObjectNode();
    out.set("items", items);
    return out;
  }

  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_MANAGE + "')")
  @Transactional
  public ObjectNode invite(UUID retailerId, JsonNode body, TenantInfo tenant) {
    requireVisible(retailerId);
    body.propertyNames()
        .forEach(name -> {
          if (!name.equals("name") && !name.equals("phone")) {
            throw ApiException.validation(
                FieldError.atPointer("/" + name, "UNKNOWN_PROPERTY", null));
          }
        });
    String name = body.path("name").isString() ? body.path("name").asString() : "";
    String phone = body.path("phone").isString() ? body.path("phone").asString() : "";
    if (phone.isBlank()) {
      throw ApiException.validation(FieldError.atPointer("/phone", "REQUIRED", null));
    }
    InvitationView invitation =
        invitations.inviteRetailerUser(retailerId, name, phone, CurrentUsers.require(), tenant);
    ObjectNode item = json.createObjectNode();
    item.put("id", invitation.id().toString());
    item.put("name", invitation.name());
    nullable(item, "phone", invitation.phone());
    item.put("status", "INVITED");
    item.putNull("lastLoginAt");
    item.put("createdAt", invitation.createdAt().toString());
    return item;
  }

  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_MANAGE + "')")
  @Transactional
  public ObjectNode deactivate(UUID retailerId, UUID userId) {
    CurrentUser caller = CurrentUsers.require();
    requireVisible(retailerId);
    boolean member =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.retailer_users WHERE retailer_id = :r AND user_id = :u)")
            .param("r", retailerId)
            .param("u", userId)
            .query(Boolean.class)
            .single();
    if (!member) {
      throw ApiException.notFound();
    }
    User user = users.findById(userId).orElseThrow(ApiException::notFound);
    if (user.status() != UserStatus.DISABLED) {
      user.deactivate(caller.id());
      sessions.revokeAll(userId, "ADMIN", null);
      audit.record(
          AuditWriter.Actor.user(caller.id()),
          "retailers.portal_user.deactivated",
          "user",
          userId,
          null);
      users.flush();
    }
    ObjectNode item = json.createObjectNode();
    item.put("id", userId.toString());
    item.put("name", user.displayName());
    nullable(item, "phone", user.phone());
    item.put("status", user.status().name());
    instant(item, "lastLoginAt", user.lastLoginAt());
    instant(item, "createdAt", user.createdAt());
    return item;
  }

  private void requireVisible(UUID retailerId) {
    Where where = new Where().and("r.id = ?", retailerId);
    Where scope = DataScopes.ownRoutes(CurrentUsers.require(), "r.route_id");
    if (scope != null) {
      where.merge(scope);
    }
    boolean found =
        jdbc.sql("SELECT EXISTS (SELECT 1 FROM core.retailers r WHERE " + where.sql() + ")")
            .params(where.params())
            .query(Boolean.class)
            .single();
    if (!found) {
      throw ApiException.notFound();
    }
  }

  private static void nullable(ObjectNode node, String name, @Nullable String value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value);
    }
  }

  private static void instant(
      ObjectNode node, String name, java.time.@Nullable OffsetDateTime value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value.toInstant().toString());
    }
  }

  private static void instant(ObjectNode node, String name, @Nullable Instant value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value.toString());
    }
  }
}
