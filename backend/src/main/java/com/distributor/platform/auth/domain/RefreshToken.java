package com.distributor.platform.auth.domain;

import com.distributor.platform.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.ColumnTransformer;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.SourceType;
import org.hibernate.annotations.UpdateTimestamp;
import org.jspecify.annotations.Nullable;

/**
 * One refresh token of a session family (core.refresh_tokens). Only the SHA-256 of the token is
 * stored. Rotation revokes the old token and links its successor; reuse revokes the family.
 */
@Entity
@Table(name = "refresh_tokens", schema = "core")
public class RefreshToken extends BaseEntity {

  /** Concurrent refreshes from two tabs within this window are not treated as theft (3.4). */
  public static final Duration ROTATION_GRACE = Duration.ofSeconds(10);

  @Column(name = "user_id", nullable = false, updatable = false)
  private UUID userId;

  @Column(name = "family_id", nullable = false, updatable = false)
  private UUID familyId;

  @Column(name = "token_hash", nullable = false, updatable = false)
  private byte[] tokenHash;

  @Column(name = "cell_id", nullable = false, updatable = false)
  private String cellId;

  @Column(name = "expires_at", nullable = false, updatable = false)
  private Instant expiresAt;

  @Column(name = "revoked_at")
  private @Nullable Instant revokedAt;

  @Column(name = "revoked_reason")
  private @Nullable String revokedReason;

  @Column(name = "replaced_by_id")
  private @Nullable UUID replacedById;

  @Column(name = "user_agent", updatable = false)
  private @Nullable String userAgent;

  @ColumnTransformer(write = "CAST(? AS inet)")
  @Column(name = "ip", updatable = false)
  private @Nullable String ip;

  @CreationTimestamp(source = SourceType.DB)
  @Column(name = "created_at", nullable = false, updatable = false)
  private @Nullable Instant createdAt;

  @UpdateTimestamp(source = SourceType.DB)
  @Column(name = "updated_at", nullable = false)
  private @Nullable Instant updatedAt;

  /** For JPA. */
  @SuppressWarnings("NullAway.Init")
  protected RefreshToken() {}

  public RefreshToken(
      UUID tenantId,
      UUID userId,
      UUID familyId,
      byte[] tokenHash,
      String cellId,
      Instant expiresAt,
      @Nullable String userAgent,
      @Nullable String ip) {
    super(tenantId);
    this.userId = userId;
    this.familyId = familyId;
    this.tokenHash = tokenHash.clone();
    this.cellId = cellId;
    this.expiresAt = expiresAt;
    this.userAgent =
        userAgent == null || userAgent.length() <= 500 ? userAgent : userAgent.substring(0, 500);
    this.ip = ip;
  }

  public boolean isRevoked() {
    return revokedAt != null;
  }

  public boolean isExpired(Instant now) {
    return !expiresAt.isAfter(now);
  }

  /** True when this token was rotated less than the grace period ago (parallel tabs). */
  public boolean rotatedWithinGrace(Instant now) {
    return "ROTATED".equals(revokedReason)
        && revokedAt != null
        && revokedAt.plus(ROTATION_GRACE).isAfter(now);
  }

  public void rotatedTo(UUID successorId, Instant now) {
    revokedAt = now;
    revokedReason = "ROTATED";
    replacedById = successorId;
  }

  public UUID userId() {
    return userId;
  }

  public UUID familyId() {
    return familyId;
  }

  public String cellId() {
    return cellId;
  }

  public Instant expiresAt() {
    return expiresAt;
  }
}
