package com.distributor.platform.auth.application;

import com.distributor.platform.auth.domain.OtpChallenge;
import com.distributor.platform.auth.domain.User;
import com.distributor.platform.auth.domain.UserType;
import com.distributor.platform.auth.infrastructure.OtpChallengeRepository;
import com.distributor.platform.auth.infrastructure.UserRepository;
import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.config.AppProperties;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.messaging.SmsSender;
import com.distributor.platform.common.phone.Phones;
import com.distributor.platform.common.security.RateLimiter;
import com.distributor.platform.common.tenant.TenantInfo;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Phone + SMS code login (API design 3.6, D2, D46, D51). The challenge is committed before the SMS
 * is sent (no remote call inside a transaction); if both gateways fail the challenge is expired and
 * the caller gets 503. Unknown phones get an identical 202 and no SMS. Codes are stored as
 * HMAC-SHA256(pepper, challengeId:code).
 */
@Service
public class OtpService {

  /** Response of a request. */
  public record Challenge(UUID challengeId, Instant expiresAt, Instant resendAvailableAt) {}

  private static final int PER_PHONE_15_MIN = 3;
  private static final int PER_PHONE_DAY = 10;

  private final OtpChallengeRepository challenges;
  private final UserRepository users;
  private final SessionService sessions;
  private final SmsSender sms;
  private final RateLimiter rateLimiter;
  private final AuditWriter audit;
  private final JdbcClient jdbc;
  private final TransactionTemplate transactions;
  private final String pepper;
  private final Clock clock;

  public OtpService(
      OtpChallengeRepository challenges,
      UserRepository users,
      SessionService sessions,
      SmsSender sms,
      RateLimiter rateLimiter,
      AuditWriter audit,
      JdbcClient jdbc,
      PlatformTransactionManager transactionManager,
      AppProperties properties,
      Clock clock) {
    this.challenges = challenges;
    this.users = users;
    this.sessions = sessions;
    this.sms = sms;
    this.rateLimiter = rateLimiter;
    this.audit = audit;
    this.jdbc = jdbc;
    this.transactions = new TransactionTemplate(transactionManager);
    this.pepper = properties.security().otpPepper();
    this.clock = clock;
  }

  /** What one transaction decided: the challenge, and the code to send (null: send nothing). */
  private record Prepared(Challenge challenge, @Nullable String code, @Nullable String phone) {}

  public Challenge request(
      String rawPhone, UserType userType, TenantInfo tenant, ClientInfo client) {
    String phone = Phones.toE164(rawPhone, "/phone");
    rateLimiter.consume(RateLimiter.Policy.OTP_PER_IP, String.valueOf(client.ip()));
    Prepared prepared =
        Objects.requireNonNull(transactions.execute(s -> prepare(phone, userType, tenant, client)));
    if (prepared.code() == null || prepared.phone() == null) {
      return prepared.challenge();
    }
    try {
      SmsSender.Receipt receipt =
          sms.send(
              prepared.phone(),
              "Your "
                  + tenant.name()
                  + " code is "
                  + prepared.code()
                  + ". It expires in 5 minutes.");
      transactions.executeWithoutResult(s ->
          challenges
              .findById(prepared.challenge().challengeId())
              .ifPresent(c -> c.sentBy(receipt.provider(), receipt.messageId())));
    } catch (ApiException e) {
      transactions.executeWithoutResult(s ->
          challenges.findById(prepared.challenge().challengeId()).ifPresent(OtpChallenge::expire));
      throw e;
    }
    return prepared.challenge();
  }

  private Prepared prepare(String phone, UserType userType, TenantInfo tenant, ClientInfo client) {
    Instant now = clock.instant();
    if (challenges.sendsToPhoneSince(phone, now.minus(Duration.ofMinutes(15))) >= PER_PHONE_15_MIN
        || challenges.sendsToPhoneSince(phone, now.minus(Duration.ofDays(1))) >= PER_PHONE_DAY) {
      throw new ApiException(ErrorCode.OTP_RATE_LIMITED);
    }
    User user = users.findPhoneUser(phone, userType.name()).filter(User::isActive).orElse(null);
    if (user != null && challenges.sendsSince(startOfTenantDay(tenant, now)) >= dailyCap()) {
      throw new ApiException(ErrorCode.OTP_DAILY_CAP_REACHED);
    }
    String code = Secrets.newOtpCode();
    OtpChallenge challenge = challenges.lockActiveForPhone(phone).orElse(null);
    if (challenge != null && challenge.isActive(now)) {
      if (challenge.resendAvailableAt().isAfter(now)) {
        throw ApiException.withRetryAfter(
            ErrorCode.OTP_RESEND_TOO_SOON, Duration.between(now, challenge.resendAvailableAt()));
      }
      challenge.resend(hash(challenge.getId(), code), now);
    } else {
      if (challenge != null) {
        challenge.expire();
        challenges.flush();
      }
      challenge =
          new OtpChallenge(
              tenant.id(), phone, user == null ? null : user.getId(), client.ip(), now);
      challenge.useCode(hash(challenge.getId(), code));
      challenges.save(challenge);
    }
    Challenge result =
        new Challenge(challenge.getId(), challenge.expiresAt(), challenge.resendAvailableAt());
    return new Prepared(result, user == null ? null : code, user == null ? null : phone);
  }

  /** Verifies a code and signs the user in (API design 3.6). Attempt counts commit on failure. */
  @Transactional(noRollbackFor = ApiException.class)
  public IssuedSession verify(
      UUID challengeId, String code, UserType userType, TenantInfo tenant, ClientInfo client) {
    OtpChallenge challenge =
        challenges.lockById(challengeId).orElseThrow(() -> new ApiException(ErrorCode.OTP_EXPIRED));
    boolean matches = Secrets.constantTimeEquals(hash(challengeId, code), challenge.codeHash());
    Instant now = clock.instant();
    switch (challenge.check(matches, now)) {
      case EXPIRED -> throw new ApiException(ErrorCode.OTP_EXPIRED);
      case LOCKED -> throw new ApiException(ErrorCode.OTP_TOO_MANY_ATTEMPTS);
      case WRONG ->
          throw ApiException.withData(
              ErrorCode.OTP_INVALID, Map.of("attemptsRemaining", challenge.attemptsRemaining()));
      case OK -> {
        // continue below
      }
    }
    User user =
        users
            .findById(Objects.requireNonNull(challenge.userId()))
            .filter(u -> u.isActive() && u.userType() == userType)
            .orElseThrow(() -> new ApiException(ErrorCode.AUTH_INVALID_CREDENTIALS));
    user.recordLogin(now);
    audit.record(
        AuditWriter.Actor.user(user.getId()),
        "auth.login.succeeded",
        "user",
        user.getId(),
        client.ip());
    return sessions.start(user, tenant, client, List.of("otp"));
  }

  private byte[] hash(UUID challengeId, String code) {
    return Secrets.hmacSha256(pepper, challengeId + ":" + code);
  }

  private long dailyCap() {
    Integer cap =
        jdbc.sql("SELECT sms_daily_cap_count FROM core.tenant_settings")
            .query(Integer.class)
            .optional()
            .orElse(500);
    return cap;
  }

  private static Instant startOfTenantDay(TenantInfo tenant, Instant now) {
    ZoneId zone = ZoneId.of(tenant.timeZone());
    return LocalDate.ofInstant(now, zone).atStartOfDay(zone).toInstant();
  }
}
