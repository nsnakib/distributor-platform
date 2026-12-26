package com.distributor.platform.auth.application;

import com.distributor.platform.auth.domain.Invitation;
import com.distributor.platform.auth.domain.LoginMethod;
import com.distributor.platform.auth.domain.PasswordHasher;
import com.distributor.platform.auth.domain.User;
import com.distributor.platform.auth.domain.UserRole;
import com.distributor.platform.auth.infrastructure.InvitationRepository;
import com.distributor.platform.auth.infrastructure.UserRepository;
import com.distributor.platform.auth.infrastructure.UserRoleRepository;
import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.config.AppProperties;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.messaging.AfterCommit;
import com.distributor.platform.common.messaging.EmailSender;
import com.distributor.platform.common.messaging.SmsSender;
import com.distributor.platform.common.phone.Phones;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.PlanLimits;
import com.distributor.platform.common.tenant.TenantDirectory;
import com.distributor.platform.common.tenant.TenantInfo;
import com.distributor.platform.common.web.CursorCodec;
import com.distributor.platform.common.web.Page;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Staff invitations (API design 3.8, 6.3): a single-use 7-day link by e-mail (EMAIL_PASSWORD) or
 * SMS (PHONE_OTP, D46). Links carry the token in the URL fragment so it never reaches access logs.
 */
@Service
public class InvitationService {

  /** A new invitation. */
  public record NewInvitation(
      LoginMethod loginMethod,
      @Nullable String email,
      @Nullable String phone,
      String name,
      List<Role> roles) {}

  /** What the accept screen shows. */
  public record Preview(
      String tenantName,
      LoginMethod loginMethod,
      @Nullable String email,
      @Nullable String phone,
      String name,
      List<Role> roles,
      Instant expiresAt) {}

  /** Result of accepting: a session for e-mail users, none for phone users (they log in by OTP). */
  public record Accepted(@Nullable IssuedSession session) {}

  private final InvitationRepository invitations;
  private final UserRepository users;
  private final UserRoleRepository roles;
  private final PasswordHasher hasher;
  private final PasswordPolicy policy;
  private final SessionService sessions;
  private final EmailSender email;
  private final SmsSender sms;
  private final AuditWriter audit;
  private final CursorCodec cursors;
  private final JdbcClient jdbc;
  private final TenantDirectory directory;
  private final AppProperties.Hosts hosts;
  private final Clock clock;
  private final PlanLimits plan;

  public InvitationService(
      InvitationRepository invitations,
      UserRepository users,
      UserRoleRepository roles,
      PasswordHasher hasher,
      PasswordPolicy policy,
      SessionService sessions,
      EmailSender email,
      SmsSender sms,
      AuditWriter audit,
      CursorCodec cursors,
      JdbcClient jdbc,
      TenantDirectory directory,
      AppProperties properties,
      Clock clock,
      PlanLimits plan) {
    this.plan = plan;
    this.invitations = invitations;
    this.users = users;
    this.roles = roles;
    this.hasher = hasher;
    this.policy = policy;
    this.sessions = sessions;
    this.email = email;
    this.sms = sms;
    this.audit = audit;
    this.cursors = cursors;
    this.jdbc = jdbc;
    this.directory = directory;
    this.hosts = properties.hosts();
    this.clock = clock;
  }

  @PreAuthorize("hasAuthority('" + Permissions.USERS_MANAGE + "')")
  @Transactional
  public InvitationView create(NewInvitation request, CurrentUser caller, TenantInfo tenant) {
    String emailAddress = null;
    String phone = null;
    if (request.loginMethod() == LoginMethod.EMAIL_PASSWORD) {
      if (request.email() == null || request.email().isBlank()) {
        throw ApiException.validation(
            FieldError.atPointer(
                "/email", "REQUIRED", "E-mail is required for this login method."));
      }
      emailAddress = request.email().trim().toLowerCase(Locale.ROOT);
      if (users.existsByEmailIgnoreCase(emailAddress)) {
        throw ApiException.withData(ErrorCode.CONFLICT_DUPLICATE, Map.of("field", "email"));
      }
    } else {
      if (request.phone() == null) {
        throw ApiException.validation(
            FieldError.atPointer("/phone", "REQUIRED", "Phone is required for this login method."));
      }
      phone = Phones.toE164(request.phone(), "/phone");
      if (users.existsByPhone(phone)) {
        throw ApiException.withData(ErrorCode.CONFLICT_DUPLICATE, Map.of("field", "phone"));
      }
    }
    requireStaffRoles(request.roles());
    plan.require(PlanLimits.Resource.STAFF_USERS, 1);
    if (invitations.openExistsFor(
        emailAddress == null ? "" : emailAddress, phone == null ? "" : phone)) {
      throw ApiException.withData(
          ErrorCode.CONFLICT_DUPLICATE, Map.of("field", emailAddress != null ? "email" : "phone"));
    }
    String token = Secrets.newToken();
    Instant now = clock.instant();
    Invitation invitation =
        invitations.save(
            new Invitation(
                tenant.id(),
                request.loginMethod(),
                emailAddress,
                phone,
                request.name().trim(),
                List.copyOf(request.roles()),
                Secrets.sha256(token),
                caller.id(),
                null,
                null,
                now));
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "users.invitation.created",
        "invitation",
        invitation.getId(),
        null,
        Map.of("roles", request.roles(), "loginMethod", request.loginMethod()),
        null,
        null);
    send(invitation, token, tenant);
    return InvitationView.of(invitation, now);
  }

  /**
   * Invites a retailer's portal user by phone; the SMS link opens the retailer portal (D2, D60).
   */
  @PreAuthorize("hasAuthority('" + Permissions.RETAILERS_MANAGE + "')")
  @Transactional
  public InvitationView inviteRetailerUser(
      UUID retailerId, String name, String phoneInput, CurrentUser caller, TenantInfo tenant) {
    if (name.isBlank()) {
      throw ApiException.validation(FieldError.atPointer("/name", "REQUIRED", null));
    }
    String phone = Phones.toE164(phoneInput, "/phone");
    boolean retailer =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.retailers WHERE id = :id AND status <> 'ARCHIVED')")
            .param("id", retailerId)
            .query(Boolean.class)
            .single();
    if (!retailer) {
      throw ApiException.notFound();
    }
    if (users.existsByPhone(phone) || invitations.openExistsFor("", phone)) {
      throw ApiException.withData(ErrorCode.CONFLICT_DUPLICATE, Map.of("field", "phone"));
    }
    String token = Secrets.newToken();
    Instant now = clock.instant();
    Invitation invitation =
        invitations.save(
            new Invitation(
                tenant.id(),
                LoginMethod.PHONE_OTP,
                null,
                phone,
                name.trim(),
                List.of(Role.RETAILER_USER),
                Secrets.sha256(token),
                caller.id(),
                null,
                retailerId,
                now));
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "retailers.portal_user.invited",
        "invitation",
        invitation.getId(),
        null,
        Map.of("retailerId", retailerId.toString()),
        null,
        null);
    send(invitation, token, tenant);
    return InvitationView.of(invitation, now);
  }

  @PreAuthorize("hasAuthority('" + Permissions.USERS_READ + "')")
  @Transactional(readOnly = true)
  public Page<InvitationView> list(
      Invitation.@Nullable Status status, int limit, @Nullable String cursor) {
    List<Object> filters = new ArrayList<>();
    filters.add(String.valueOf(status));
    CursorCodec.Position after = cursors.decode(cursor, filters);
    StringBuilder sql = new StringBuilder("SELECT id FROM core.invitations WHERE true");
    if (status != null) {
      sql.append(
          switch (status) {
            case PENDING ->
                " AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()";
            case ACCEPTED -> " AND accepted_at IS NOT NULL";
            case REVOKED -> " AND revoked_at IS NOT NULL";
            case EXPIRED ->
                " AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at <= now()";
          });
    }
    if (after != null) {
      sql.append(" AND (created_at, id) < (:afterAt, :afterId)");
    }
    sql.append(" ORDER BY created_at DESC, id DESC LIMIT :limit");
    JdbcClient.StatementSpec query = jdbc.sql(sql.toString()).param("limit", limit + 1);
    if (after != null) {
      query =
          query
              .param("afterAt", java.sql.Timestamp.from(after.createdAt()))
              .param("afterId", after.id());
    }
    List<UUID> ids =
        query.query((rs, i) -> Objects.requireNonNull(rs.getObject(1, UUID.class))).list();
    Instant now = clock.instant();
    List<InvitationView> items = new ArrayList<>();
    for (UUID id : ids.subList(0, Math.min(limit, ids.size()))) {
      invitations.findById(id).ifPresent(i -> items.add(InvitationView.of(i, now)));
    }
    String next = null;
    if (ids.size() > limit && !items.isEmpty()) {
      InvitationView last = items.get(items.size() - 1);
      next = cursors.encode(new CursorCodec.Position(last.createdAt(), last.id()), filters);
    }
    return new Page<>(items, next);
  }

  @PreAuthorize("hasAuthority('" + Permissions.USERS_MANAGE + "')")
  @Transactional
  public InvitationView resend(UUID id, CurrentUser caller, TenantInfo tenant) {
    Invitation invitation = invitations.findById(id).orElseThrow(ApiException::notFound);
    Instant now = clock.instant();
    if (invitation.status(now) != Invitation.Status.PENDING
        && invitation.status(now) != Invitation.Status.EXPIRED) {
      throw new ApiException(ErrorCode.INVITATION_NOT_PENDING);
    }
    String token = Secrets.newToken();
    if (invitation.status(now) == Invitation.Status.EXPIRED) {
      // An expired invitation is renewed with a new window.
      invitation.reissueExpired(Secrets.sha256(token), now);
    } else {
      invitation.reissue(Secrets.sha256(token), now);
    }
    audit.record(
        AuditWriter.Actor.user(caller.id()), "users.invitation.resent", "invitation", id, null);
    send(invitation, token, tenant);
    return InvitationView.of(invitation, now);
  }

  @PreAuthorize("hasAuthority('" + Permissions.USERS_MANAGE + "')")
  @Transactional
  public InvitationView revoke(UUID id, CurrentUser caller) {
    Invitation invitation = invitations.findById(id).orElseThrow(ApiException::notFound);
    Instant now = clock.instant();
    if (invitation.status(now) != Invitation.Status.PENDING) {
      throw new ApiException(ErrorCode.INVITATION_NOT_PENDING);
    }
    invitation.revoke(now);
    audit.record(
        AuditWriter.Actor.user(caller.id()), "users.invitation.revoked", "invitation", id, null);
    return InvitationView.of(invitation, now);
  }

  /**
   * Invites the first Owner of a new tenant on behalf of a platform admin (BE-1.06). Runs inside
   * the provisioning transaction; the e-mail goes out after it commits.
   */
  @Transactional(propagation = Propagation.MANDATORY)
  public UUID inviteOwner(
      TenantInfo tenant, String ownerEmail, String ownerName, UUID platformAdminId) {
    String token = Secrets.newToken();
    Instant now = clock.instant();
    Invitation invitation =
        invitations.save(
            new Invitation(
                tenant.id(),
                LoginMethod.EMAIL_PASSWORD,
                ownerEmail.trim().toLowerCase(Locale.ROOT),
                null,
                ownerName.trim(),
                List.of(Role.OWNER),
                Secrets.sha256(token),
                null,
                platformAdminId,
                null,
                now));
    send(invitation, token, tenant);
    return invitation.getId();
  }

  @Transactional(readOnly = true)
  public Preview preview(String token, TenantInfo tenant) {
    Invitation invitation = usable(invitations.findByTokenHash(Secrets.sha256(token)).orElse(null));
    return new Preview(
        tenant.name(),
        invitation.loginMethod(),
        invitation.email(),
        invitation.phone(),
        invitation.displayName(),
        invitation.roles(),
        invitation.expiresAt());
  }

  /** Creates the user from the invitation; an e-mail invitee is signed in straight away. */
  @Transactional
  public Accepted accept(
      String token, String name, @Nullable String password, TenantInfo tenant, ClientInfo client) {
    Invitation invitation = usable(invitations.lockByTokenHash(Secrets.sha256(token)).orElse(null));
    Instant now = clock.instant();
    User user;
    if (invitation.loginMethod() == LoginMethod.EMAIL_PASSWORD) {
      if (password == null) {
        throw ApiException.validation(FieldError.atPointer("/password", "REQUIRED", null));
      }
      policy.check(password, "/password");
      String address = Objects.requireNonNull(invitation.email());
      if (users.existsByEmailIgnoreCase(address)) {
        throw ApiException.withData(ErrorCode.CONFLICT_DUPLICATE, Map.of("field", "email"));
      }
      user = User.staffWithPassword(tenant.id(), name.trim(), address, hasher.hash(password), null);
    } else {
      String phone = Objects.requireNonNull(invitation.phone());
      if (users.existsByPhone(phone)) {
        throw ApiException.withData(ErrorCode.CONFLICT_DUPLICATE, Map.of("field", "phone"));
      }
      UUID retailerId = invitation.retailerId();
      user =
          retailerId == null
              ? User.staffWithPhone(tenant.id(), name.trim(), phone, null)
              : User.retailer(tenant.id(), name.trim(), phone, invitation.invitedBy());
    }
    users.saveAndFlush(user);
    if (invitation.retailerId() != null) {
      jdbc.sql(
              "INSERT INTO core.retailer_users (tenant_id, retailer_id, user_id, created_by)"
                  + " VALUES (:t, :r, :u, :by)")
          .param("t", tenant.id())
          .param("r", invitation.retailerId())
          .param("u", user.getId())
          .param("by", invitation.invitedBy())
          .update();
    }
    for (Role role : invitation.roles()) {
      roles.save(new UserRole(tenant.id(), user.getId(), role, user.getId()));
    }
    invitation.accept(user.getId(), now);
    if (invitation.roles().contains(Role.OWNER)) {
      int activated =
          jdbc.sql(
                  "UPDATE core.tenants SET status = 'ACTIVE', updated_at = now() WHERE status = 'PROVISIONING'")
              .update();
      if (activated > 0) {
        directory.evict(tenant.slug());
      }
    }
    audit.record(
        AuditWriter.Actor.user(user.getId()),
        "users.invitation.accepted",
        "user",
        user.getId(),
        null,
        Map.of("roles", invitation.roles()),
        null,
        client.ip());
    if (invitation.loginMethod() == LoginMethod.PHONE_OTP) {
      return new Accepted(null);
    }
    user.recordLogin(now);
    return new Accepted(sessions.start(user, tenant, client, List.of("pwd")));
  }

  private Invitation usable(@Nullable Invitation invitation) {
    Instant now = clock.instant();
    if (invitation == null || invitation.status(now) == Invitation.Status.REVOKED) {
      throw new ApiException(ErrorCode.INVITATION_INVALID);
    }
    if (invitation.status(now) != Invitation.Status.PENDING) {
      throw new ApiException(ErrorCode.INVITATION_EXPIRED);
    }
    return invitation;
  }

  private void send(Invitation invitation, String token, TenantInfo tenant) {
    String origin =
        invitation.retailerId() == null
            ? hosts.staffOrigin(tenant.slug())
            : hosts.portalOrigin(tenant.slug());
    String link = origin + "/invite#token=" + token;
    String to = invitation.email();
    String phone = invitation.phone();
    if (to != null) {
      AfterCommit.run(
          "invitation e-mail",
          () ->
              email.send(
                  to,
                  "You are invited to " + tenant.name(),
                  "Hello "
                      + invitation.displayName()
                      + ",\n\nYou have been invited to "
                      + tenant.name()
                      + ". Open this link within 7 days to accept:\n\n"
                      + link));
    } else if (phone != null) {
      AfterCommit.run(
          "invitation SMS",
          () -> sms.send(phone, tenant.name() + " invited you. Accept within 7 days: " + link));
    }
  }

  static void requireStaffRoles(List<Role> requested) {
    if (requested.isEmpty() || requested.stream().anyMatch(r -> !r.isStaff())) {
      throw ApiException.validation(
          FieldError.atPointer("/roles", "INVALID_VALUE", "Choose one or more staff roles."));
    }
  }
}
