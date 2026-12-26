package com.distributor.platform.console.application;

import com.distributor.platform.auth.domain.PasswordHasher;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.RateLimiter;
import com.distributor.platform.common.security.TokenService;
import com.distributor.platform.console.infrastructure.ConsoleDatabase;
import com.distributor.platform.console.infrastructure.Totp;
import com.distributor.platform.console.infrastructure.TotpSecretCipher;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Platform admin sign-in on the console host (API design 3.8, D60): e-mail, password and a TOTP
 * code, all three required. Tokens have audience "platform", live 5 minutes and carry no tenant.
 * Repeated failures for one account lock it for 15 minutes (423).
 */
@Service
public class PlatformAuthService {

  private static final Logger LOG = LoggerFactory.getLogger(PlatformAuthService.class);

  /** A signed-in admin's access token. */
  public record PlatformSession(String accessToken, long expiresIn) {}

  private record Admin(
      UUID id, String passwordHash, @Nullable String totpSecretEncHex, String status) {}

  private final ConsoleDatabase console;
  private final PasswordHasher hasher;
  private final TotpSecretCipher cipher;
  private final TokenService tokens;
  private final RateLimiter rateLimiter;
  private final Clock clock;

  /** Last accepted TOTP step per admin: a code is accepted once (replay protection). */
  private final Cache<UUID, Long> lastStep =
      Caffeine.newBuilder().expireAfterWrite(Duration.ofMinutes(5)).build();

  public PlatformAuthService(
      ConsoleDatabase console,
      PasswordHasher hasher,
      TotpSecretCipher cipher,
      TokenService tokens,
      RateLimiter rateLimiter,
      Clock clock) {
    this.console = console;
    this.hasher = hasher;
    this.cipher = cipher;
    this.tokens = tokens;
    this.rateLimiter = rateLimiter;
    this.clock = clock;
  }

  public PlatformSession login(String email, String password, String totp, String ip) {
    String address = email.trim().toLowerCase(Locale.ROOT);
    rateLimiter.consume(RateLimiter.Policy.LOGIN_PER_IP, ip);
    rateLimiter.consume(RateLimiter.Policy.PLATFORM_LOGIN_PER_ACCOUNT, address);
    Optional<Admin> found =
        console
            .jdbc()
            .sql(
                "SELECT id, password_hash, totp_secret_enc, status FROM core.platform_admins WHERE email = :email")
            .param("email", address)
            .query((rs, i) ->
                new Admin(
                    Objects.requireNonNull(rs.getObject("id", UUID.class)),
                    Objects.requireNonNull(rs.getString("password_hash")),
                    hex(rs.getBytes("totp_secret_enc")),
                    Objects.requireNonNull(rs.getString("status"))))
            .optional();
    if (found.isEmpty()) {
      hasher.spendTime(password);
      throw new ApiException(ErrorCode.AUTH_INVALID_CREDENTIALS);
    }
    Admin admin = found.get();
    if (!hasher.matches(password, admin.passwordHash())) {
      throw new ApiException(ErrorCode.AUTH_INVALID_CREDENTIALS);
    }
    if (!"ACTIVE".equals(admin.status())) {
      throw new ApiException(ErrorCode.AUTH_ACCOUNT_DISABLED);
    }
    String secretHex = admin.totpSecretEncHex();
    if (secretHex == null) {
      throw new ApiException(ErrorCode.AUTH_MFA_REQUIRED); // not enrolled: login refused (D60)
    }
    Instant now = clock.instant();
    long step =
        Totp.matchingStep(
            cipher.decrypt(java.util.HexFormat.of().parseHex(secretHex), admin.id().toString()),
            totp,
            now);
    Long previous = lastStep.getIfPresent(admin.id());
    if (step < 0 || (previous != null && step <= previous)) {
      throw new ApiException(ErrorCode.AUTH_MFA_INVALID);
    }
    lastStep.put(admin.id(), step);
    console
        .jdbc()
        .sql(
            "UPDATE core.platform_admins SET last_login_at = now(), updated_at = now() WHERE id = :id")
        .param("id", admin.id())
        .update();
    LOG.info("Platform admin {} signed in", admin.id());
    String token =
        tokens.issue(
            new TokenService.Grant(
                admin.id(),
                "platform",
                null,
                null,
                List.of(),
                Ids.newId(),
                null,
                List.of("pwd", "otp")));
    return new PlatformSession(token, tokens.ttlFor("platform").toSeconds());
  }

  private static @Nullable String hex(byte @Nullable [] bytes) {
    return bytes == null ? null : java.util.HexFormat.of().formatHex(bytes);
  }
}
