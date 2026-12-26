package com.distributor.platform.auth.domain;

import com.distributor.platform.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.SourceType;
import org.hibernate.annotations.UpdateTimestamp;
import org.jspecify.annotations.Nullable;

/** A staff or retailer user of one tenant (core.users). Login state changes are domain methods. */
@Entity
@Table(name = "users", schema = "core")
public class User extends BaseEntity {

  /** Failed logins before a temporary lock (API design 3.5). */
  public static final int MAX_FAILED_LOGINS = 10;

  public static final Duration LOCK_DURATION = Duration.ofMinutes(15);

  @Enumerated(EnumType.STRING)
  @Column(name = "user_type", nullable = false, updatable = false)
  private UserType userType;

  @Enumerated(EnumType.STRING)
  @Column(name = "login_method", nullable = false, updatable = false)
  private LoginMethod loginMethod;

  @Column(name = "display_name", nullable = false)
  private String displayName;

  @Column(name = "email", columnDefinition = "citext")
  private @Nullable String email;

  @Column(name = "phone_e164")
  private @Nullable String phone;

  @Column(name = "password_hash")
  private @Nullable String passwordHash;

  @Enumerated(EnumType.STRING)
  @Column(name = "status", nullable = false)
  private UserStatus status;

  @Column(name = "failed_login_count", nullable = false)
  private int failedLoginCount;

  @Column(name = "locked_until")
  private @Nullable Instant lockedUntil;

  @Column(name = "last_login_at")
  private @Nullable Instant lastLoginAt;

  @Column(name = "locale")
  private @Nullable String locale;

  @CreationTimestamp(source = SourceType.DB)
  @Column(name = "created_at", nullable = false, updatable = false)
  private @Nullable Instant createdAt;

  @UpdateTimestamp(source = SourceType.DB)
  @Column(name = "updated_at", nullable = false)
  private @Nullable Instant updatedAt;

  @Column(name = "created_by", updatable = false)
  private @Nullable UUID createdBy;

  @Column(name = "updated_by")
  private @Nullable UUID updatedBy;

  @Version
  @Column(name = "version", nullable = false)
  private long version;

  /** For JPA. */
  @SuppressWarnings("NullAway.Init")
  protected User() {}

  private User(
      UUID tenantId,
      UserType userType,
      LoginMethod loginMethod,
      String displayName,
      @Nullable String email,
      @Nullable String phone,
      @Nullable String passwordHash,
      @Nullable UUID createdBy) {
    super(tenantId);
    this.userType = userType;
    this.loginMethod = loginMethod;
    this.displayName = displayName;
    this.email = email;
    this.phone = phone;
    this.passwordHash = passwordHash;
    this.status = UserStatus.ACTIVE;
    this.createdBy = createdBy;
    this.updatedBy = createdBy;
  }

  /** A staff user who signs in with e-mail and password. */
  public static User staffWithPassword(
      UUID tenantId,
      String displayName,
      String email,
      String passwordHash,
      @Nullable UUID createdBy) {
    return new User(
        tenantId,
        UserType.STAFF,
        LoginMethod.EMAIL_PASSWORD,
        displayName,
        email,
        null,
        passwordHash,
        createdBy);
  }

  /** A staff user who signs in with phone and SMS code (D46). */
  public static User staffWithPhone(
      UUID tenantId, String displayName, String phone, @Nullable UUID createdBy) {
    return new User(
        tenantId, UserType.STAFF, LoginMethod.PHONE_OTP, displayName, null, phone, null, createdBy);
  }

  /** A retailer (portal) user; always phone and SMS code (D2). */
  public static User retailer(
      UUID tenantId, String displayName, String phone, @Nullable UUID createdBy) {
    return new User(
        tenantId,
        UserType.RETAILER,
        LoginMethod.PHONE_OTP,
        displayName,
        null,
        phone,
        null,
        createdBy);
  }

  public boolean isLocked(Instant now) {
    return lockedUntil != null && lockedUntil.isAfter(now);
  }

  public boolean isActive() {
    return status == UserStatus.ACTIVE;
  }

  /** Counts a failed password; returns true if this failure locked the account. */
  public boolean recordFailedLogin(Instant now) {
    failedLoginCount++;
    if (failedLoginCount >= MAX_FAILED_LOGINS) {
      failedLoginCount = 0;
      lockedUntil = now.plus(LOCK_DURATION);
      return true;
    }
    return false;
  }

  public void recordLogin(Instant now) {
    failedLoginCount = 0;
    lockedUntil = null;
    lastLoginAt = now;
  }

  public void changePassword(String newHash, @Nullable UUID by) {
    if (loginMethod != LoginMethod.EMAIL_PASSWORD) {
      throw new IllegalStateException("Only e-mail users have a password");
    }
    passwordHash = newHash;
    failedLoginCount = 0;
    lockedUntil = null;
    updatedBy = by;
  }

  public void deactivate(UUID by) {
    status = UserStatus.DISABLED;
    updatedBy = by;
  }

  public void reactivate(UUID by) {
    status = UserStatus.ACTIVE;
    failedLoginCount = 0;
    lockedUntil = null;
    updatedBy = by;
  }

  public void rename(String name, UUID by) {
    displayName = name;
    updatedBy = by;
  }

  public void changePhone(@Nullable String newPhone, UUID by) {
    if (newPhone == null && loginMethod == LoginMethod.PHONE_OTP) {
      throw new IllegalArgumentException("A phone user needs a phone number");
    }
    phone = newPhone;
    updatedBy = by;
  }

  public void changeLanguage(@Nullable String language, UUID by) {
    locale = language;
    updatedBy = by;
  }

  public UserType userType() {
    return userType;
  }

  public LoginMethod loginMethod() {
    return loginMethod;
  }

  public String displayName() {
    return displayName;
  }

  public @Nullable String email() {
    return email;
  }

  public @Nullable String phone() {
    return phone;
  }

  public @Nullable String passwordHash() {
    return passwordHash;
  }

  public UserStatus status() {
    return status;
  }

  public @Nullable Instant lockedUntil() {
    return lockedUntil;
  }

  public @Nullable Instant lastLoginAt() {
    return lastLoginAt;
  }

  public @Nullable String locale() {
    return locale;
  }

  public @Nullable Instant createdAt() {
    return createdAt;
  }

  public long version() {
    return version;
  }
}
