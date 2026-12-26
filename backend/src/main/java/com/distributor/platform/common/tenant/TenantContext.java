package com.distributor.platform.common.tenant;

import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import org.jspecify.annotations.Nullable;

/**
 * The tenant, actor and request of the current unit of work. Set from the host (and token) for
 * requests and by TenantJobRunner for jobs; never from a request body (D13). The transaction
 * manager copies it into app.tenant_id at the start of every transaction.
 */
public final class TenantContext {

  /** Current values; actorLabel is "system:<job>" for jobs. */
  public record Values(
      UUID tenantId,
      @Nullable UUID userId,
      @Nullable String requestId,
      @Nullable String actorLabel) {

    public Values withUser(UUID user) {
      return new Values(tenantId, user, requestId, actorLabel);
    }
  }

  private static final ThreadLocal<@Nullable Values> CURRENT = new ThreadLocal<>();

  private TenantContext() {}

  public static Optional<Values> current() {
    return Optional.ofNullable(CURRENT.get());
  }

  /** The current tenant; fails if there is none (a programming error, not a client error). */
  public static UUID requireTenantId() {
    Values values = CURRENT.get();
    if (values == null) {
      throw new IllegalStateException("No tenant context");
    }
    return values.tenantId();
  }

  public static void set(Values values) {
    CURRENT.set(values);
  }

  public static void clear() {
    CURRENT.remove();
  }

  /** Runs with the given context and restores the previous one afterwards. */
  public static <T> T callAs(Values values, Supplier<T> work) {
    Values previous = CURRENT.get();
    CURRENT.set(values);
    try {
      return work.get();
    } finally {
      if (previous == null) {
        CURRENT.remove();
      } else {
        CURRENT.set(previous);
      }
    }
  }
}
