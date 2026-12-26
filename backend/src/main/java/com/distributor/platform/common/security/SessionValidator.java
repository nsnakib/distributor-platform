package com.distributor.platform.common.security;

import java.util.UUID;

/**
 * Whether a session (refresh-token family, claim sid) is still active. Deactivation and "log out
 * everywhere" revoke the family; access tokens of a revoked session stop working within the cache
 * period (API design 3.4: at most 30 s). Implemented by the auth module.
 */
public interface SessionValidator {

  boolean isActive(UUID tenantId, UUID sessionId);

  /** Forget a cached answer after this instance revoked the session itself. */
  void evict(UUID sessionId);
}
