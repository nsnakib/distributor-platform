package com.distributor.platform.auth.application;

import com.distributor.platform.auth.domain.LoginMethod;
import com.distributor.platform.auth.domain.PasswordHasher;
import com.distributor.platform.auth.domain.User;
import com.distributor.platform.auth.infrastructure.UserRepository;
import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.security.RateLimiter;
import com.distributor.platform.common.tenant.TenantInfo;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Staff e-mail + password login (API design 3.5): same answer for unknown e-mail and wrong
 * password, dummy hash for unknown users, 10 failures lock the account for 15 minutes, 30 attempts
 * per IP per 15 minutes. Failure counts and audit rows commit even though the request fails.
 */
@Service
public class LoginService {

  private static final Logger LOG = LoggerFactory.getLogger(LoginService.class);

  private final UserRepository users;
  private final PasswordHasher hasher;
  private final SessionService sessions;
  private final RateLimiter rateLimiter;
  private final AuditWriter audit;
  private final Clock clock;

  public LoginService(
      UserRepository users,
      PasswordHasher hasher,
      SessionService sessions,
      RateLimiter rateLimiter,
      AuditWriter audit,
      Clock clock) {
    this.users = users;
    this.hasher = hasher;
    this.sessions = sessions;
    this.rateLimiter = rateLimiter;
    this.audit = audit;
    this.clock = clock;
  }

  @Transactional(noRollbackFor = ApiException.class)
  public IssuedSession login(String email, String password, TenantInfo tenant, ClientInfo client) {
    rateLimiter.consume(RateLimiter.Policy.LOGIN_PER_IP, String.valueOf(client.ip()));
    Optional<User> found = users.findStaffByEmail(email.trim());
    if (found.isEmpty()
        || found.get().loginMethod() != LoginMethod.EMAIL_PASSWORD
        || found.get().passwordHash() == null) {
      hasher.spendTime(password);
      if (found.isPresent()) {
        LOG.info("AUTH_LOGIN_METHOD_MISMATCH for user {}", found.get().getId());
      }
      throw new ApiException(ErrorCode.AUTH_INVALID_CREDENTIALS);
    }
    User user = found.get();
    Instant now = clock.instant();
    if (user.isLocked(now)) {
      hasher.spendTime(password);
      throw ApiException.withRetryAfter(
          ErrorCode.AUTH_ACCOUNT_LOCKED,
          Duration.between(now, Objects.requireNonNull(user.lockedUntil())));
    }
    if (!hasher.matches(password, Objects.requireNonNull(user.passwordHash()))) {
      boolean locked = user.recordFailedLogin(now);
      audit.record(
          AuditWriter.Actor.user(user.getId()),
          "auth.login.failed",
          "user",
          user.getId(),
          client.ip());
      if (locked) {
        audit.record(
            AuditWriter.Actor.user(user.getId()),
            "auth.account.locked",
            "user",
            user.getId(),
            client.ip());
      }
      throw new ApiException(ErrorCode.AUTH_INVALID_CREDENTIALS);
    }
    if (!user.isActive()) {
      throw new ApiException(ErrorCode.AUTH_ACCOUNT_DISABLED);
    }
    user.recordLogin(now);
    audit.record(
        AuditWriter.Actor.user(user.getId()),
        "auth.login.succeeded",
        "user",
        user.getId(),
        client.ip());
    return sessions.start(user, tenant, client, List.of("pwd"));
  }
}
