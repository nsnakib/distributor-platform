package com.distributor.platform.auth.domain;

import com.distributor.platform.common.persistence.BaseEntity;
import com.distributor.platform.common.security.Role;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.annotations.SourceType;
import org.hibernate.annotations.UpdateTimestamp;
import org.hibernate.type.SqlTypes;
import org.jspecify.annotations.Nullable;

/** A single-use, 7-day invitation (core.invitations); only the token's hash is stored. */
@Entity
@Table(name = "invitations", schema = "core")
public class Invitation extends BaseEntity {

  public static final Duration VALIDITY = Duration.ofDays(7);

  /** Derived status (API design 6.3). */
  public enum Status {
    PENDING,
    ACCEPTED,
    EXPIRED,
    REVOKED
  }

  @Enumerated(EnumType.STRING)
  @Column(name = "login_method", nullable = false, updatable = false)
  private LoginMethod loginMethod;

  @Column(name = "email", columnDefinition = "citext", updatable = false)
  private @Nullable String email;

  @Column(name = "phone_e164", updatable = false)
  private @Nullable String phone;

  @Column(name = "display_name", updatable = false)
  private @Nullable String displayName;

  @JdbcTypeCode(SqlTypes.ARRAY)
  @Column(name = "roles", nullable = false, columnDefinition = "text[]", updatable = false)
  private List<String> roles;

  @Column(name = "retailer_id", updatable = false)
  private @Nullable UUID retailerId;

  @Column(name = "token_hash", nullable = false)
  private byte[] tokenHash;

  @Column(name = "invited_by", updatable = false)
  private @Nullable UUID invitedBy;

  @Column(name = "invited_by_platform_admin", updatable = false)
  private @Nullable UUID invitedByPlatformAdmin;

  @Column(name = "expires_at", nullable = false)
  private Instant expiresAt;

  @Column(name = "accepted_at")
  private @Nullable Instant acceptedAt;

  @Column(name = "revoked_at")
  private @Nullable Instant revokedAt;

  @Column(name = "user_id")
  private @Nullable UUID userId;

  @CreationTimestamp(source = SourceType.DB)
  @Column(name = "created_at", nullable = false, updatable = false)
  private @Nullable Instant createdAt;

  @UpdateTimestamp(source = SourceType.DB)
  @Column(name = "updated_at", nullable = false)
  private @Nullable Instant updatedAt;

  @Version
  @Column(name = "version", nullable = false)
  private long version;

  /** For JPA. */
  @SuppressWarnings("NullAway.Init")
  protected Invitation() {}

  public Invitation(
      UUID tenantId,
      LoginMethod loginMethod,
      @Nullable String email,
      @Nullable String phone,
      String displayName,
      List<Role> roles,
      byte[] tokenHash,
      @Nullable UUID invitedBy,
      @Nullable UUID invitedByPlatformAdmin,
      @Nullable UUID retailerId,
      Instant now) {
    super(tenantId);
    this.retailerId = retailerId;
    this.loginMethod = loginMethod;
    this.email = email;
    this.phone = phone;
    this.displayName = displayName;
    this.roles = roles.stream().map(Enum::name).toList();
    this.tokenHash = tokenHash.clone();
    this.invitedBy = invitedBy;
    this.invitedByPlatformAdmin = invitedByPlatformAdmin;
    this.expiresAt = now.plus(VALIDITY);
  }

  public Status status(Instant now) {
    if (acceptedAt != null) {
      return Status.ACCEPTED;
    }
    if (revokedAt != null) {
      return Status.REVOKED;
    }
    return expiresAt.isAfter(now) ? Status.PENDING : Status.EXPIRED;
  }

  /** A fresh token and a new 7-day window. */
  public void reissue(byte[] newTokenHash, Instant now) {
    requirePending(now);
    tokenHash = newTokenHash.clone();
    expiresAt = now.plus(VALIDITY);
  }

  /** Renews an invitation that expired unused (resend after 7 days). */
  public void reissueExpired(byte[] newTokenHash, Instant now) {
    if (status(now) != Status.EXPIRED) {
      throw new IllegalStateException("Invitation is " + status(now));
    }
    tokenHash = newTokenHash.clone();
    expiresAt = now.plus(VALIDITY);
  }

  public void revoke(Instant now) {
    requirePending(now);
    revokedAt = now;
  }

  public void accept(UUID newUserId, Instant now) {
    requirePending(now);
    acceptedAt = now;
    userId = newUserId;
  }

  private void requirePending(Instant now) {
    if (status(now) != Status.PENDING) {
      throw new IllegalStateException("Invitation is " + status(now));
    }
  }

  public @Nullable UUID invitedBy() {
    return invitedBy;
  }

  public @Nullable UUID retailerId() {
    return retailerId;
  }

  public LoginMethod loginMethod() {
    return loginMethod;
  }

  public @Nullable String email() {
    return email;
  }

  public @Nullable String phone() {
    return phone;
  }

  public String displayName() {
    return displayName == null ? "" : displayName;
  }

  public List<Role> roles() {
    return roles.stream().map(Role::valueOf).toList();
  }

  public Instant expiresAt() {
    return expiresAt;
  }

  public @Nullable Instant acceptedAt() {
    return acceptedAt;
  }

  public @Nullable Instant createdAt() {
    return createdAt;
  }
}
