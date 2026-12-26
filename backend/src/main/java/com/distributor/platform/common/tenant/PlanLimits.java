package com.distributor.platform.common.tenant;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import java.util.Map;
import java.util.Objects;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Plan quotas (system architecture 11: "per-tenant rate and plan limits"). Checked inside the
 * creating transaction, so the tenant context is set and RLS applies. A limit is a ceiling on
 * resources that count towards the plan, not a billing rule; {@code ENTERPRISE} is unlimited.
 */
@Component
public final class PlanLimits {

  /** What a plan caps. */
  public enum Resource {
    STAFF_USERS(
        "users",
        "SELECT (SELECT count(*) FROM core.users WHERE user_type = 'STAFF' AND status <> 'DISABLED')"
            + " + (SELECT count(*) FROM core.invitations WHERE retailer_id IS NULL"
            + " AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now())"),
    WAREHOUSES("warehouses", "SELECT count(*) FROM core.warehouses WHERE status = 'ACTIVE'"),
    RETAILERS("retailers", "SELECT count(*) FROM core.retailers WHERE status <> 'ARCHIVED'");

    final String label;
    final String countSql;

    Resource(String label, String countSql) {
      this.label = label;
      this.countSql = countSql;
    }
  }

  private static final long UNLIMITED = Long.MAX_VALUE;

  private static final Map<String, Map<Resource, Long>> LIMITS =
      Map.of(
          "TRIAL",
          Map.of(Resource.STAFF_USERS, 5L, Resource.WAREHOUSES, 1L, Resource.RETAILERS, 100L),
          "STANDARD",
          Map.of(Resource.STAFF_USERS, 50L, Resource.WAREHOUSES, 10L, Resource.RETAILERS, 5000L),
          "ENTERPRISE",
          Map.of(
              Resource.STAFF_USERS, UNLIMITED,
              Resource.WAREHOUSES, UNLIMITED,
              Resource.RETAILERS, UNLIMITED));

  private final JdbcClient jdbc;

  PlanLimits(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** The cap of {@code plan} for {@code resource}. */
  public static long limitOf(String plan, Resource resource) {
    Map<Resource, Long> caps = LIMITS.get(plan);
    if (caps == null) {
      caps = Objects.requireNonNull(LIMITS.get("STANDARD"));
    }
    return caps.getOrDefault(resource, UNLIMITED);
  }

  /**
   * Throws 422 PLAN_LIMIT_REACHED when adding {@code adding} more of {@code resource} would exceed
   * the current tenant's plan. Must run in a tenant transaction.
   */
  public void require(Resource resource, int adding) {
    String plan =
        jdbc.sql("SELECT plan FROM core.tenants WHERE id = core.current_tenant_id()")
            .query(String.class)
            .single();
    long limit = limitOf(plan, resource);
    if (limit == UNLIMITED) {
      return;
    }
    long used = jdbc.sql(resource.countSql).query(Long.class).single();
    if (used + adding > limit) {
      throw ApiException.withData(
          ErrorCode.PLAN_LIMIT_REACHED,
          Map.of("resource", resource.label, "limit", limit, "plan", plan));
    }
  }
}
