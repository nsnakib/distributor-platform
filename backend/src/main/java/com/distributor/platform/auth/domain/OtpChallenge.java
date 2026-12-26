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
 * A one-time code sent by SMS (core.otp_challenges, D2): 5 minutes, 5 attempts, resend after 60 s.
 * userId is null when the phone is unknown; the API answers identically (no enumeration).
 */
@Entity
@Table(name = "otp_challenges", schema = "core")
public class OtpChallenge extends BaseEntity {

  public static final Duration VALIDITY = Duration.ofMinutes(5);
  public static final Duration RESEND_AFTER = Duration.ofSeconds(60);
  public static final int MAX_ATTEMPTS = 5;

  /** Result of checking a code. */
  public enum Check {
    OK,
    WRONG,
    LOCKED,
    EXPIRED
  }

  @Column(name = "phone_e164", nullable = false, updatable = false)
  private String phone;

  @Column(name = "user_id", updatable = false)
  private @Nullable UUID userId;

  @Column(name = "code_hash", nullable = false)
  private byte[] codeHash;

  @Column(name = "expires_at", nullable = false)
  private Instant expiresAt;

  @Column(name = "status", nullable = false)
  private String status;

  @Column(name = "attempts", nullable = false)
  private short attempts;

  @Column(name = "last_sent_at", nullable = false)
  private Instant lastSentAt;

  @Column(name = "send_count", nullable = false)
  private short sendCount;

  @Column(name = "verified_at")
  private @Nullable Instant verifiedAt;

  @Column(name = "provider")
  private @Nullable String provider;

  @Column(name = "provider_message_id")
  private @Nullable String providerMessageId;

  @ColumnTransformer(write = "CAST(? AS inet)")
  @Column(name = "request_ip", updatable = false)
  private @Nullable String requestIp;

  @CreationTimestamp(source = SourceType.DB)
  @Column(name = "created_at", nullable = false, updatable = false)
  private @Nullable Instant createdAt;

  @UpdateTimestamp(source = SourceType.DB)
  @Column(name = "updated_at", nullable = false)
  private @Nullable Instant updatedAt;

  /** For JPA. */
  @SuppressWarnings("NullAway.Init")
  protected OtpChallenge() {}

  public OtpChallenge(
      UUID tenantId, String phone, @Nullable UUID userId, @Nullable String requestIp, Instant now) {
    super(tenantId);
    this.phone = phone;
    this.userId = userId;
    this.requestIp = requestIp;
    this.codeHash = new byte[32];
    this.status = "ACTIVE";
    this.attempts = 0;
    this.sendCount = 1;
    this.lastSentAt = now;
    this.expiresAt = now.plus(VALIDITY);
  }

  /** Sets the code's hash (computed with the id, so the id must exist first). */
  public void useCode(byte[] hash) {
    codeHash = hash.clone();
  }

  public boolean isActive(Instant now) {
    return "ACTIVE".equals(status) && expiresAt.isAfter(now);
  }

  public Instant resendAvailableAt() {
    return lastSentAt.plus(RESEND_AFTER);
  }

  /** A new code for the same challenge: new expiry, attempts reset. */
  public void resend(byte[] newCodeHash, Instant now) {
    codeHash = newCodeHash.clone();
    lastSentAt = now;
    expiresAt = now.plus(VALIDITY);
    attempts = 0;
    sendCount++;
  }

  public void expire() {
    if ("ACTIVE".equals(status)) {
      status = "EXPIRED";
    }
  }

  public void sentBy(String providerName, String messageId) {
    provider = providerName;
    providerMessageId = messageId;
  }

  /** Checks a code whose hash the caller computed; counts wrong attempts. */
  public Check check(boolean codeMatches, Instant now) {
    if ("LOCKED".equals(status)) {
      return Check.LOCKED;
    }
    if (!"ACTIVE".equals(status) || !expiresAt.isAfter(now)) {
      expire();
      return Check.EXPIRED;
    }
    if (codeMatches && userId != null) {
      status = "VERIFIED";
      verifiedAt = now;
      return Check.OK;
    }
    attempts++;
    if (attempts >= MAX_ATTEMPTS) {
      status = "LOCKED";
      return Check.LOCKED;
    }
    return Check.WRONG;
  }

  public int attemptsRemaining() {
    return Math.max(0, MAX_ATTEMPTS - attempts);
  }

  public String phone() {
    return phone;
  }

  public @Nullable UUID userId() {
    return userId;
  }

  public byte[] codeHash() {
    return codeHash.clone();
  }

  public Instant expiresAt() {
    return expiresAt;
  }
}
