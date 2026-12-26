package com.distributor.platform.common.security;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;
import java.time.Duration;
import org.springframework.stereotype.Component;

/**
 * Token buckets per key (API design 5.9). In-process for stage 1; Redis-backed from stage 2, so
 * with N instances the effective limit is up to N times higher until then.
 */
@Component
public final class RateLimiter {

  /** Named limits. */
  public enum Policy {
    LOGIN_PER_IP(30, Duration.ofMinutes(15), ErrorCode.RATE_LIMITED),
    OTP_PER_IP(20, Duration.ofHours(1), ErrorCode.OTP_RATE_LIMITED),
    PASSWORD_RESET_PER_IP(10, Duration.ofHours(1), ErrorCode.RATE_LIMITED),
    PLATFORM_LOGIN_PER_ACCOUNT(10, Duration.ofMinutes(15), ErrorCode.AUTH_ACCOUNT_LOCKED),
    PER_USER(600, Duration.ofMinutes(1), ErrorCode.RATE_LIMITED),
    PER_TENANT(6000, Duration.ofMinutes(1), ErrorCode.RATE_LIMITED);

    final long capacity;
    final Duration period;
    final ErrorCode code;

    Policy(long capacity, Duration period, ErrorCode code) {
      this.capacity = capacity;
      this.period = period;
      this.code = code;
    }
  }

  private final Cache<String, Bucket> buckets =
      Caffeine.newBuilder().expireAfterAccess(Duration.ofHours(2)).maximumSize(200_000).build();

  /** Consumes one token or throws the policy's 429/423 with Retry-After. */
  public void consume(Policy policy, String key) {
    Bucket bucket =
        buckets.get(
            policy.name() + ":" + key,
            k ->
                Bucket.builder()
                    .addLimit(
                        Bandwidth.builder()
                            .capacity(policy.capacity)
                            .refillGreedy(policy.capacity, policy.period)
                            .build())
                    .build());
    ConsumptionProbe probe = bucket.tryConsumeAndReturnRemaining(1);
    if (!probe.isConsumed()) {
      throw ApiException.withRetryAfter(
          policy.code, Duration.ofNanos(probe.getNanosToWaitForRefill()));
    }
  }

  /** For tests. */
  public void reset() {
    buckets.invalidateAll();
  }
}
