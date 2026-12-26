package com.distributor.platform.auth.application;

import com.distributor.platform.auth.domain.LoginMethod;
import com.distributor.platform.auth.domain.PasswordHasher;
import com.distributor.platform.auth.domain.PasswordResetToken;
import com.distributor.platform.auth.domain.User;
import com.distributor.platform.auth.infrastructure.PasswordResetTokenRepository;
import com.distributor.platform.auth.infrastructure.UserRepository;
import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.config.AppProperties;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.messaging.AfterCommit;
import com.distributor.platform.common.messaging.EmailSender;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.RateLimiter;
import com.distributor.platform.common.tenant.TenantInfo;
import java.time.Clock;
import java.time.Instant;
import java.util.Objects;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Password change and reset (API design 3.8). Reset answers 202 whether or not the e-mail exists.
 */
@Service
public class PasswordService {

  private final UserRepository users;
  private final PasswordResetTokenRepository resetTokens;
  private final PasswordHasher hasher;
  private final PasswordPolicy policy;
  private final SessionService sessions;
  private final EmailSender email;
  private final RateLimiter rateLimiter;
  private final AuditWriter audit;
  private final AppProperties.Hosts hosts;
  private final Clock clock;

  public PasswordService(
      UserRepository users,
      PasswordResetTokenRepository resetTokens,
      PasswordHasher hasher,
      PasswordPolicy policy,
      SessionService sessions,
      EmailSender email,
      RateLimiter rateLimiter,
      AuditWriter audit,
      AppProperties properties,
      Clock clock) {
    this.users = users;
    this.resetTokens = resetTokens;
    this.hasher = hasher;
    this.policy = policy;
    this.sessions = sessions;
    this.email = email;
    this.rateLimiter = rateLimiter;
    this.audit = audit;
    this.hosts = properties.hosts();
    this.clock = clock;
  }

  /** Changes the caller's password and ends their other sessions. */
  @Transactional
  public void change(
      CurrentUser caller, String currentPassword, String newPassword, ClientInfo client) {
    User user =
        users
            .findById(caller.id())
            .orElseThrow(() -> new ApiException(ErrorCode.AUTH_TOKEN_INVALID));
    String hash = user.passwordHash();
    if (user.loginMethod() != LoginMethod.EMAIL_PASSWORD
        || hash == null
        || !hasher.matches(currentPassword, hash)) {
      throw new ApiException(ErrorCode.AUTH_INVALID_CREDENTIALS);
    }
    policy.check(newPassword, "/newPassword");
    user.changePassword(hasher.hash(newPassword), caller.id());
    sessions.revokeAll(user.getId(), "PASSWORD_CHANGED", caller.sessionId());
    audit.record(
        AuditWriter.Actor.user(user.getId()),
        "auth.password.changed",
        "user",
        user.getId(),
        client.ip());
  }

  @Transactional
  public void requestReset(String emailAddress, TenantInfo tenant, ClientInfo client) {
    rateLimiter.consume(RateLimiter.Policy.PASSWORD_RESET_PER_IP, String.valueOf(client.ip()));
    users
        .findStaffByEmail(emailAddress.trim())
        .filter(u -> u.isActive() && u.loginMethod() == LoginMethod.EMAIL_PASSWORD)
        .ifPresent(user -> {
          String token = Secrets.newToken();
          resetTokens.save(
              new PasswordResetToken(
                  tenant.id(), user.getId(), Secrets.sha256(token), client.ip(), clock.instant()));
          audit.record(
              AuditWriter.Actor.user(user.getId()),
              "auth.password_reset.requested",
              "user",
              user.getId(),
              client.ip());
          String to = Objects.requireNonNull(user.email());
          String link = hosts.staffOrigin(tenant.slug()) + "/reset-password#token=" + token;
          AfterCommit.run(
              "password reset e-mail",
              () ->
                  email.send(
                      to,
                      "Reset your " + tenant.name() + " password",
                      "Open this link within 30 minutes to set a new password:\n\n"
                          + link
                          + "\n\nIf you did not ask for this, ignore this e-mail."));
        });
  }

  /** Sets a new password with a reset token and ends every session of the user. */
  @Transactional
  public void confirmReset(String token, String newPassword, ClientInfo client) {
    PasswordResetToken reset =
        resetTokens
            .lockByHash(Secrets.sha256(token))
            .orElseThrow(() -> new ApiException(ErrorCode.PASSWORD_RESET_TOKEN_INVALID));
    Instant now = clock.instant();
    if (!reset.isUsable(now)) {
      throw new ApiException(ErrorCode.PASSWORD_RESET_TOKEN_INVALID);
    }
    policy.check(newPassword, "/newPassword");
    User user =
        users
            .findById(reset.userId())
            .orElseThrow(() -> new ApiException(ErrorCode.PASSWORD_RESET_TOKEN_INVALID));
    user.changePassword(hasher.hash(newPassword), user.getId());
    reset.use(now);
    sessions.revokeAll(user.getId(), "PASSWORD_CHANGED", null);
    audit.record(
        AuditWriter.Actor.user(user.getId()),
        "auth.password_reset.completed",
        "user",
        user.getId(),
        client.ip());
  }
}
