package com.distributor.platform.auth.application;

import com.distributor.platform.auth.domain.User;
import com.distributor.platform.auth.domain.UserRole;
import com.distributor.platform.auth.domain.UserStatus;
import com.distributor.platform.auth.domain.UserType;
import com.distributor.platform.auth.infrastructure.UserRepository;
import com.distributor.platform.auth.infrastructure.UserRoleRepository;
import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.phone.Phones;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.TenantInfo;
import com.distributor.platform.common.web.CursorCodec;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Page;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Staff users and roles (API design 6.3), and the caller's own profile (6.2 /me). */
@Service
public class UserService {

  /** A JSON Merge Patch of a user; "set" flags distinguish absent from null. */
  public record UserPatch(
      @Nullable String displayName,
      boolean phoneSet,
      @Nullable String phone,
      @Nullable String language) {}

  private static final Set<String> LANGUAGES = Set.of("en", "bn");

  private final UserRepository users;
  private final UserRoleRepository roles;
  private final SessionService sessions;
  private final AuditWriter audit;
  private final CursorCodec cursors;
  private final JdbcClient jdbc;
  private final EntityManager entityManager;

  public UserService(
      UserRepository users,
      UserRoleRepository roles,
      SessionService sessions,
      AuditWriter audit,
      CursorCodec cursors,
      JdbcClient jdbc,
      EntityManager entityManager) {
    this.users = users;
    this.roles = roles;
    this.sessions = sessions;
    this.audit = audit;
    this.cursors = cursors;
    this.jdbc = jdbc;
    this.entityManager = entityManager;
  }

  @PreAuthorize("hasAuthority('" + Permissions.USERS_READ + "')")
  @Transactional(readOnly = true)
  public Page<UserView> list(
      @Nullable Set<UserStatus> statuses,
      @Nullable Role role,
      @Nullable String q,
      int limit,
      @Nullable String cursor) {
    List<Object> filters =
        List.of(
            String.valueOf(statuses == null ? null : new java.util.TreeSet<>(statuses)),
            String.valueOf(role),
            String.valueOf(q));
    CursorCodec.Position after = cursors.decode(cursor, filters);
    StringBuilder sql =
        new StringBuilder("SELECT u.id FROM core.users u WHERE u.user_type = 'STAFF'");
    if (statuses != null && !statuses.isEmpty()) {
      sql.append(" AND u.status IN (:statuses)");
    }
    if (role != null) {
      sql.append(
          " AND EXISTS (SELECT 1 FROM core.user_roles r WHERE r.tenant_id = u.tenant_id AND r.user_id = u.id AND r.role = :role)");
    }
    if (q != null && !q.isBlank()) {
      sql.append(
          " AND (u.display_name ILIKE :q OR u.email::text ILIKE :q OR u.phone_e164 LIKE :q)");
    }
    if (after != null) {
      sql.append(" AND (u.created_at, u.id) < (:afterAt, :afterId)");
    }
    sql.append(" ORDER BY u.created_at DESC, u.id DESC LIMIT :limit");
    JdbcClient.StatementSpec query = jdbc.sql(sql.toString()).param("limit", limit + 1);
    if (statuses != null && !statuses.isEmpty()) {
      query = query.param("statuses", statuses.stream().map(Enum::name).toList());
    }
    if (role != null) {
      query = query.param("role", role.name());
    }
    if (q != null && !q.isBlank()) {
      query =
          query.param(
              "q",
              "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
    }
    if (after != null) {
      query =
          query
              .param("afterAt", java.sql.Timestamp.from(after.createdAt()))
              .param("afterId", after.id());
    }
    List<UUID> ids =
        query.query((rs, i) -> Objects.requireNonNull(rs.getObject(1, UUID.class))).list();
    List<UUID> pageIds = ids.subList(0, Math.min(limit, ids.size()));
    Map<UUID, List<Role>> rolesByUser =
        roles.findByUsers(pageIds).stream()
            .collect(
                Collectors.groupingBy(
                    UserRole::userId, Collectors.mapping(UserRole::role, Collectors.toList())));
    Map<UUID, User> byId =
        users.findAllById(pageIds).stream().collect(Collectors.toMap(User::getId, u -> u));
    List<UserView> items = new ArrayList<>();
    for (UUID id : pageIds) {
      User user = byId.get(id);
      if (user != null) {
        items.add(UserView.of(user, sorted(rolesByUser.getOrDefault(id, List.of()))));
      }
    }
    String next = null;
    if (ids.size() > limit && !items.isEmpty()) {
      UserView last = items.get(items.size() - 1);
      next = cursors.encode(new CursorCodec.Position(last.createdAt(), last.id()), filters);
    }
    return new Page<>(items, next);
  }

  @PreAuthorize("hasAuthority('" + Permissions.USERS_READ + "')")
  @Transactional(readOnly = true)
  public UserView get(UUID id) {
    return view(staff(id));
  }

  @PreAuthorize("hasAuthority('" + Permissions.USERS_MANAGE + "')")
  @Transactional
  public UserView update(UUID id, @Nullable String ifMatch, UserPatch patch, CurrentUser caller) {
    User user = staff(id);
    ETags.requireMatch(ifMatch, user.version());
    applyPatch(user, patch, caller.id());
    users.saveAndFlush(user);
    audit.record(AuditWriter.Actor.user(caller.id()), "users.user.updated", "user", id, null);
    return view(user);
  }

  /** Replaces the role set; the last active Owner keeps OWNER (422 LAST_OWNER). */
  @PreAuthorize("hasAuthority('" + Permissions.USERS_MANAGE + "')")
  @Transactional
  public UserView replaceRoles(
      UUID id, @Nullable String ifMatch, List<Role> newRoles, CurrentUser caller) {
    InvitationService.requireStaffRoles(newRoles);
    User user = staff(id);
    ETags.requireMatch(ifMatch, user.version());
    List<Role> before = currentRoles(id);
    Set<Role> after = EnumSet.copyOf(newRoles);
    if (before.contains(Role.OWNER) && !after.contains(Role.OWNER) && user.isActive()) {
      requireAnotherOwner(id);
    }
    roles.deleteByUser(id);
    roles.flush();
    for (Role role : after) {
      roles.save(new UserRole(user.tenantId(), id, role, caller.id()));
    }
    entityManager.lock(user, LockModeType.OPTIMISTIC_FORCE_INCREMENT);
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "users.roles.replaced",
        "user",
        id,
        Map.of("roles", before),
        Map.of("roles", sorted(List.copyOf(after))),
        null,
        null);
    users.flush();
    return view(user);
  }

  @PreAuthorize("hasAuthority('" + Permissions.USERS_MANAGE + "')")
  @Transactional
  public UserView deactivate(UUID id, CurrentUser caller) {
    User user = staff(id);
    if (user.status() == UserStatus.DISABLED) {
      return view(user);
    }
    if (currentRoles(id).contains(Role.OWNER)) {
      requireAnotherOwner(id);
    }
    user.deactivate(caller.id());
    sessions.revokeAll(id, "ADMIN", null);
    audit.record(AuditWriter.Actor.user(caller.id()), "users.user.deactivated", "user", id, null);
    users.flush();
    return view(user);
  }

  @PreAuthorize("hasAuthority('" + Permissions.USERS_MANAGE + "')")
  @Transactional
  public UserView reactivate(UUID id, CurrentUser caller) {
    User user = staff(id);
    if (user.status() == UserStatus.DISABLED) {
      user.reactivate(caller.id());
      audit.record(AuditWriter.Actor.user(caller.id()), "users.user.reactivated", "user", id, null);
      users.flush();
    }
    return view(user);
  }

  /** The caller's own profile, roles and permissions. */
  @Transactional(readOnly = true)
  public MeView me(CurrentUser caller, TenantInfo tenant) {
    User user =
        users
            .findById(caller.id())
            .orElseThrow(() -> new ApiException(ErrorCode.AUTH_TOKEN_INVALID));
    return meView(user, caller, tenant);
  }

  @Transactional
  public MeView updateMe(
      CurrentUser caller,
      @Nullable String ifMatch,
      @Nullable String displayName,
      @Nullable String language,
      TenantInfo tenant) {
    User user =
        users
            .findById(caller.id())
            .orElseThrow(() -> new ApiException(ErrorCode.AUTH_TOKEN_INVALID));
    ETags.requireMatch(ifMatch, user.version());
    applyPatch(user, new UserPatch(displayName, false, null, language), caller.id());
    users.saveAndFlush(user);
    return meView(user, caller, tenant);
  }

  private MeView meView(User user, CurrentUser caller, TenantInfo tenant) {
    List<Role> userRoles = currentRoles(user.getId());
    return new MeView(
        user.getId(),
        user.displayName(),
        user.email(),
        user.phone(),
        user.userType().name(),
        user.loginMethod(),
        user.locale(),
        userRoles,
        Permissions.of(userRoles),
        caller.retailerId(),
        new MeView.TenantSummary(
            tenant.id(),
            tenant.slug(),
            tenant.name(),
            jdbc.sql("SELECT country_code FROM core.tenants WHERE id = :id")
                .param("id", tenant.id())
                .query(String.class)
                .single(),
            tenant.timeZone(),
            tenant.currency(),
            tenant.locale()),
        user.version());
  }

  private void applyPatch(User user, UserPatch patch, UUID by) {
    List<FieldError> errors = new ArrayList<>();
    if (patch.displayName() != null
        && (patch.displayName().isBlank() || patch.displayName().length() > 200)) {
      errors.add(FieldError.atPointer("/displayName", "LENGTH", "Use 1 to 200 characters."));
    }
    if (patch.language() != null && !LANGUAGES.contains(patch.language())) {
      errors.add(FieldError.atPointer("/language", "INVALID_VALUE", "Use en or bn."));
    }
    String phone = null;
    if (patch.phoneSet() && patch.phone() != null) {
      phone = Phones.toE164(patch.phone(), "/phone");
      if (!phone.equals(user.phone()) && users.existsByPhone(phone)) {
        throw ApiException.withData(ErrorCode.CONFLICT_DUPLICATE, Map.of("field", "phone"));
      }
    }
    if (patch.phoneSet()
        && patch.phone() == null
        && user.loginMethod() == com.distributor.platform.auth.domain.LoginMethod.PHONE_OTP) {
      errors.add(FieldError.atPointer("/phone", "REQUIRED", "A phone user needs a phone number."));
    }
    if (!errors.isEmpty()) {
      throw new ApiException(ErrorCode.VALIDATION_FAILED, null, Map.of(), errors, null);
    }
    if (patch.displayName() != null) {
      user.rename(patch.displayName().trim(), by);
    }
    if (patch.language() != null) {
      user.changeLanguage(patch.language(), by);
    }
    if (patch.phoneSet()) {
      user.changePhone(phone, by);
    }
  }

  private void requireAnotherOwner(UUID userId) {
    List<UUID> owners = roles.lockActiveOwners();
    if (owners.stream().noneMatch(o -> !o.equals(userId))) {
      throw new ApiException(ErrorCode.LAST_OWNER);
    }
  }

  /** Staff users only; anything else (including other tenants' ids, hidden by RLS) is 404. */
  private User staff(UUID id) {
    return users
        .findById(id)
        .filter(u -> u.userType() == UserType.STAFF)
        .orElseThrow(ApiException::notFound);
  }

  private List<Role> currentRoles(UUID userId) {
    return sorted(roles.findByUser(userId).stream().map(UserRole::role).toList());
  }

  private UserView view(User user) {
    return UserView.of(user, currentRoles(user.getId()));
  }

  private static List<Role> sorted(List<Role> list) {
    return list.stream().sorted(Comparator.naturalOrder()).toList();
  }

  /** Read-only role catalogue (GET /roles). */
  @PreAuthorize("hasAuthority('" + Permissions.USERS_READ + "')")
  public List<Map<String, Object>> roleCatalogue() {
    List<Map<String, Object>> result = new ArrayList<>();
    for (Role role : Role.values()) {
      if (role.isStaff()) {
        result.add(
            Map.of("code", role, "permissions", new java.util.TreeSet<>(Permissions.of(role))));
      }
    }
    return result;
  }

  /** Visible for the cleanup job. */
  static Instant olderThan(Instant now, int days) {
    return now.minus(java.time.Duration.ofDays(days));
  }
}
