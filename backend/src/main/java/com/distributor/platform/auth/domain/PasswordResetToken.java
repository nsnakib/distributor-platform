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

/** Single-use, 30-minute password reset token (core.password_reset_tokens); hash only. */
@Entity
@Table(name = "password_reset_tokens", schema = "core")
public class PasswordResetToken extends BaseEntity {

  public static final Duration VALIDITY = Duration.ofMinutes(30);

  @Column(name = "user_id", nullable = false, updatable = false)
  private UUID userId;

  @Column(name = "token_hash", nullable = false, updatable = false)
  private byte[] tokenHash;

  @Column(name = "expires_at", nullable = false, updatable = false)
  private Instant expiresAt;

  @Column(name = "used_at")
  private @Nullable Instant usedAt;

  @ColumnTransformer(write = "CAST(? AS inet)")
  @Column(name = "requested_ip", updatable = false)
  private @Nullable String requestedIp;

  @CreationTimestamp(source = SourceType.DB)
  @Column(name = "created_at", nullable = false, updatable = false)
  private @Nullable Instant createdAt;

  @UpdateTimestamp(source = SourceType.DB)
  @Column(name = "updated_at", nullable = false)
  private @Nullable Instant updatedAt;

  /** For JPA. */
  @SuppressWarnings("NullAway.Init")
  protected PasswordResetToken() {}

  public PasswordResetToken(
      UUID tenantId, UUID userId, byte[] tokenHash, @Nullable String requestedIp, Instant now) {
    super(tenantId);
    this.userId = userId;
    this.tokenHash = tokenHash.clone();
    this.requestedIp = requestedIp;
    this.expiresAt = now.plus(VALIDITY);
  }

  public boolean isUsable(Instant now) {
    return usedAt == null && expiresAt.isAfter(now);
  }

  public void use(Instant now) {
    usedAt = now;
  }

  public UUID userId() {
    return userId;
  }
}
