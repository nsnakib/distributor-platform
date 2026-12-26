package com.distributor.platform.auth.application;

import com.distributor.platform.auth.domain.RefreshToken;
import com.distributor.platform.auth.domain.User;
import com.distributor.platform.auth.domain.UserType;
import com.distributor.platform.auth.infrastructure.RefreshTokenRepository;
import com.distributor.platform.auth.infrastructure.UserRepository;
import com.distributor.platform.auth.infrastructure.UserRoleRepository;
import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.config.AppProperties;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.security.SessionValidator;
import com.distributor.platform.common.security.TokenService;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.tenant.TenantInfo;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Sessions (API design 3.4, 3.7, D12): an access token plus a rotating refresh token whose family
 * id is the session id (sid). Refresh tokens start with their tenant id, so a token presented on
 * another tenant's host is recognised (TENANT_MISMATCH) and its family revoked.
 */
@Service
public class SessionService {

  /** Refresh lifetimes, idle and absolute (API design 3.4). */
  private record Lifetime(Duration idle, Duration absolute) {}

  private static final Lifetime STAFF = new Lifetime(Duration.ofHours(24), Duration.ofDays(14));
  private static final Lifetime RETAILER = new Lifetime(Duration.ofDays(30), Duration.ofDays(90));

  private final RefreshTokenRepository refreshTokens;
  private final UserRepository users;
  private final UserRoleRepository roles;
  private final TokenService tokens;
  private final SessionValidator sessions;
  private final AuditWriter audit;
  private final JdbcClient jdbc;
  private final TransactionTemplate separateTransaction;
  private final String cellId;
  private final Clock clock;

  public SessionService(
      RefreshTokenRepository refreshTokens,
      UserRepository users,
      UserRoleRepository roles,
      TokenService tokens,
      SessionValidator sessions,
      AuditWriter audit,
      JdbcClient jdbc,
      PlatformTransactionManager transactionManager,
      AppProperties properties,
      Clock clock) {
    this.refreshTokens = refreshTokens;
    this.users = users;
    this.roles = roles;
    this.tokens = tokens;
    this.sessions = sessions;
    this.audit = audit;
    this.jdbc = jdbc;
    this.separateTransaction = new TransactionTemplate(transactionManager);
    this.separateTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    this.cellId = properties.cell().id();
    this.clock = clock;
  }

  /** Starts a new session (new family) for a user who just authenticated. */
  @Transactional
  public IssuedSession start(User user, TenantInfo tenant, ClientInfo client, List<String> amr) {
    Instant now = clock.instant();
    UUID family = Ids.newId();
    String raw = newRefreshToken(tenant.id());
    Instant expiresAt = now.plus(lifetime(user).idle());
    refreshTokens.save(
        new RefreshToken(
            tenant.id(),
            user.getId(),
            family,
            Secrets.sha256(raw),
            cellId,
            expiresAt,
            client.userAgent(),
            client.ip()));
    return issue(user, tenant, family, amr, raw, expiresAt);
  }

  /** Rotates a refresh token (API design 3.7). Changes before a failure are kept (revocations). */
  @Transactional(noRollbackFor = ApiException.class)
  public IssuedSession refresh(
      @Nullable String raw, TenantInfo tenant, String audience, ClientInfo client) {
    UUID tokenTenant = tenantOf(raw);
    if (raw == null || tokenTenant == null) {
      throw new ApiException(ErrorCode.AUTH_REFRESH_INVALID);
    }
    byte[] hash = Secrets.sha256(raw);
    if (!tokenTenant.equals(tenant.id())) {
      revokeInOtherTenant(tokenTenant, hash);
      throw new ApiException(ErrorCode.TENANT_MISMATCH);
    }
    RefreshToken token =
        refreshTokens
            .lockByHash(hash)
            .orElseThrow(() -> new ApiException(ErrorCode.AUTH_REFRESH_INVALID));
    Instant now = clock.instant();
    if (!cellId.equals(token.cellId())) {
      throw new ApiException(ErrorCode.AUTH_REFRESH_INVALID);
    }
    User user =
        users
            .findById(token.userId())
            .orElseThrow(() -> new ApiException(ErrorCode.AUTH_REFRESH_INVALID));
    if (token.isRevoked()) {
      if (token.rotatedWithinGrace(now) && user.isActive()) {
        // A parallel tab already rotated it: the browser holds the successor cookie; only a new
        // access token.
        return issue(user, tenant, token.familyId(), List.of("refresh"), null, null);
      }
      refreshTokens.revokeFamily(token.familyId(), "REUSE_DETECTED", now);
      sessions.evict(token.familyId());
      audit.record(
          AuditWriter.Actor.user(user.getId()),
          "auth.refresh.reused",
          "user",
          user.getId(),
          client.ip());
      throw new ApiException(ErrorCode.AUTH_REFRESH_REUSED);
    }
    if (token.isExpired(now) || !audience.equals(audienceOf(user))) {
      throw new ApiException(ErrorCode.AUTH_REFRESH_INVALID);
    }
    if (!user.isActive()) {
      refreshTokens.revokeFamily(token.familyId(), "ADMIN", now);
      sessions.evict(token.familyId());
      throw new ApiException(ErrorCode.AUTH_ACCOUNT_DISABLED);
    }
    Lifetime lifetime = lifetime(user);
    Instant familyStart = refreshTokens.familyStart(token.familyId()).orElse(now);
    Instant absoluteEnd = familyStart.plus(lifetime.absolute());
    Instant expiresAt = min(now.plus(lifetime.idle()), absoluteEnd);
    if (!expiresAt.isAfter(now)) {
      refreshTokens.revokeFamily(token.familyId(), "LOGOUT", now);
      throw new ApiException(ErrorCode.AUTH_REFRESH_INVALID);
    }
    String successorRaw = newRefreshToken(tenant.id());
    RefreshToken successor =
        refreshTokens.save(
            new RefreshToken(
                tenant.id(),
                user.getId(),
                token.familyId(),
                Secrets.sha256(successorRaw),
                cellId,
                expiresAt,
                client.userAgent(),
                client.ip()));
    token.rotatedTo(successor.getId(), now);
    return issue(user, tenant, token.familyId(), List.of("refresh"), successorRaw, expiresAt);
  }

  /** Revokes the session of a refresh token; unknown tokens are ignored (logout is idempotent). */
  @Transactional
  public void logout(@Nullable String raw, TenantInfo tenant) {
    if (raw == null || !tenant.id().equals(tenantOf(raw))) {
      return;
    }
    refreshTokens
        .lockByHash(Secrets.sha256(raw))
        .ifPresent(token -> {
          refreshTokens.revokeFamily(token.familyId(), "LOGOUT", clock.instant());
          sessions.evict(token.familyId());
        });
  }

  /** Revokes all sessions of a user, optionally keeping one (the caller's). */
  @Transactional
  public void revokeAll(UUID userId, String reason, @Nullable UUID keepFamily) {
    List<UUID> families =
        refreshTokens.revokeAllOfUser(
            userId, reason, clock.instant(), keepFamily == null ? new UUID(0, 0) : keepFamily);
    families.forEach(sessions::evict);
  }

  private IssuedSession issue(
      User user,
      TenantInfo tenant,
      UUID family,
      List<String> amr,
      @Nullable String refreshRaw,
      @Nullable Instant refreshExpiresAt) {
    List<Role> userRoles = roles.findByUser(user.getId()).stream().map(r -> r.role()).toList();
    UUID retailerId = user.userType() == UserType.RETAILER ? retailerOf(user.getId()) : null;
    String audience = audienceOf(user);
    String access =
        tokens.issue(
            new TokenService.Grant(
                user.getId(),
                audience,
                tenant.id(),
                tenant.slug(),
                userRoles,
                family,
                retailerId,
                amr));
    return new IssuedSession(
        access,
        tokens.ttlFor(audience).toSeconds(),
        refreshRaw,
        refreshExpiresAt,
        refreshRaw == null ? null : Secrets.newCsrfToken(),
        new SessionUserView(
            user.getId(), user.displayName(), user.userType().name(), userRoles, retailerId));
  }

  private @Nullable UUID retailerOf(UUID userId) {
    return jdbc.sql("SELECT retailer_id FROM core.retailer_users WHERE user_id = :user")
        .param("user", userId)
        .query(UUID.class)
        .optional()
        .orElse(null);
  }

  private void revokeInOtherTenant(UUID otherTenant, byte[] hash) {
    TenantContext.Values values = new TenantContext.Values(otherTenant, null, null, null);
    TenantContext.callAs(
        values,
        () -> {
          separateTransaction.executeWithoutResult(s ->
              refreshTokens
                  .lockByHash(hash)
                  .ifPresent(t ->
                      refreshTokens.revokeFamily(t.familyId(), "REUSE_DETECTED", clock.instant())));
          return null;
        });
  }

  static String audienceOf(User user) {
    return user.userType() == UserType.RETAILER ? "portal" : "staff";
  }

  private static Lifetime lifetime(User user) {
    return user.userType() == UserType.RETAILER ? RETAILER : STAFF;
  }

  private static String newRefreshToken(UUID tenantId) {
    return tenantId.toString().replace("-", "") + "." + Secrets.newToken();
  }

  private static @Nullable UUID tenantOf(@Nullable String raw) {
    if (raw == null || raw.length() < 34 || raw.charAt(32) != '.') {
      return null;
    }
    String hex = raw.substring(0, 32);
    try {
      return new UUID(
          Long.parseUnsignedLong(hex.substring(0, 16), 16),
          Long.parseUnsignedLong(hex.substring(16), 16));
    } catch (NumberFormatException e) {
      return null;
    }
  }

  private static Instant min(Instant a, Instant b) {
    return a.isBefore(b) ? a : b;
  }
}
