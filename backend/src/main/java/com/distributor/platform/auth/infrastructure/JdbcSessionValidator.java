package com.distributor.platform.auth.infrastructure;

import com.distributor.platform.common.security.SessionValidator;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Duration;
import java.util.UUID;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** A session is active while its family has an unrevoked token; answers cached 30 s (3.4). */
@Component
final class JdbcSessionValidator implements SessionValidator {

  private final RefreshTokenRepository tokens;
  private final TransactionTemplate readOnly;
  private final Cache<UUID, Boolean> cache =
      Caffeine.newBuilder().expireAfterWrite(Duration.ofSeconds(30)).maximumSize(100_000).build();

  JdbcSessionValidator(RefreshTokenRepository tokens, PlatformTransactionManager transactions) {
    this.tokens = tokens;
    this.readOnly = new TransactionTemplate(transactions);
    this.readOnly.setReadOnly(true);
  }

  @Override
  public boolean isActive(UUID tenantId, UUID sessionId) {
    return cache.get(
        sessionId, sid -> Boolean.TRUE.equals(readOnly.execute(s -> tokens.familyActive(sid))));
  }

  @Override
  public void evict(UUID sessionId) {
    cache.invalidate(sessionId);
  }
}
