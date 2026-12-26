package com.distributor.platform.common.audit;

import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.tenant.TenantContext;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * Appends to core.audit_log (append-only ledger) inside the caller's transaction, so the audit row
 * commits or rolls back with the change. Never write passwords, tokens or codes into before/after.
 */
@Component
public class AuditWriter {

  /** Who did it. */
  public record Actor(String type, @Nullable UUID id, @Nullable String label) {

    public static Actor user(UUID id) {
      return new Actor("USER", id, null);
    }

    public static Actor platformAdmin(UUID id) {
      return new Actor("PLATFORM_ADMIN", id, null);
    }

    public static Actor system(String job) {
      return new Actor("SYSTEM", null, "system:" + job);
    }
  }

  private final JdbcClient jdbc;
  private final JsonMapper json;

  public AuditWriter(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public void record(
      Actor actor,
      String action,
      String entityType,
      UUID entityId,
      @Nullable Map<String, ?> before,
      @Nullable Map<String, ?> after,
      @Nullable String reason,
      @Nullable String ip) {
    TenantContext.Values context =
        TenantContext.current()
            .orElseThrow(() -> new IllegalStateException("Audit needs a tenant context"));
    jdbc.sql(
            "INSERT INTO core.audit_log (id, tenant_id, actor_type, actor_id, actor_label, action, entity_type,"
                + " entity_id, before, after, reason, request_id, ip) VALUES (:id, :tenant, :actorType, :actorId,"
                + " :actorLabel, :action, :entityType, :entityId, CAST(:before AS jsonb), CAST(:after AS jsonb),"
                + " :reason, :requestId, CAST(:ip AS inet))")
        .param("id", Ids.newId())
        .param("tenant", context.tenantId())
        .param("actorType", actor.type())
        .param("actorId", actor.id())
        .param("actorLabel", actor.label())
        .param("action", action)
        .param("entityType", entityType)
        .param("entityId", entityId)
        .param("before", before == null ? null : json.writeValueAsString(before))
        .param("after", after == null ? null : json.writeValueAsString(after))
        .param("reason", reason)
        .param("requestId", context.requestId())
        .param("ip", ip)
        .update();
  }

  public void record(
      Actor actor, String action, String entityType, UUID entityId, @Nullable String ip) {
    record(actor, action, entityType, entityId, null, null, null, ip);
  }
}
