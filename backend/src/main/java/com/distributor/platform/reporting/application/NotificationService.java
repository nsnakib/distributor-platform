package com.distributor.platform.reporting.application;

import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.context.MessageSource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * In-app notifications (BE-7.05): a person sees their own; the relay job creates them from outbox
 * events. Titles and bodies are rendered when read, in the reader's language (English or Bangla),
 * from the template key and the stored payload, so a language change applies to old messages too.
 */
@Service
public class NotificationService {

  private static final Set<String> LIST_PARAMS = Set.of("unread", "limit", "cursor");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;
  private final MessageSource messages;

  public NotificationService(
      JdbcClient jdbc, JsonMapper json, KeysetCursor cursors, MessageSource messages) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
    this.messages = messages;
  }

  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params, Locale locale) {
    CurrentUser caller = CurrentUsers.require();
    for (String name : params.keySet()) {
      if (!LIST_PARAMS.contains(name)) {
        throw ApiException.validation(
            FieldError.atParameter(name, "UNKNOWN_FIELD", "This filter does not exist."));
      }
    }
    int limit;
    try {
      limit =
          Limits.pageSize(
              params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
    String unread = params.get("unread");
    if (unread != null && !unread.equals("true") && !unread.equals("false")) {
      throw ApiException.validation(FieldError.atParameter("unread", "INVALID_VALUE", null));
    }
    boolean onlyUnread = "true".equals(unread);
    String fingerprint = "notifications|" + onlyUnread;
    UUID after = null;
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      after = cursors.decode(cursor, fingerprint, 0).id();
    }
    record Row(UUID id, ObjectNode node) {}
    List<Row> rows =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT id, template_key, payload::text AS payload, read_at, created_at FROM core.notifications"
                        + " WHERE recipient_user_id = :u AND channel = 'IN_APP'"
                        + " AND (NOT :unread OR read_at IS NULL) AND (CAST(:after AS uuid) IS NULL OR id < :after)"
                        + " ORDER BY id DESC LIMIT "
                        + (limit + 1))
                .param("u", caller.id())
                .param("unread", onlyUnread)
                .param("after", after)
                .query((rs, n) -> {
                  ObjectNode node = json.createObjectNode();
                  String key = rs.getString("template_key");
                  JsonNode payload = json.readTree(rs.getString("payload"));
                  node.put("id", rs.getString("id"));
                  node.put("templateKey", key);
                  node.put("title", render(key, "subject", payload, locale));
                  node.put("body", render(key, "body", payload, locale));
                  node.set("payload", payload);
                  OffsetDateTime readAt = rs.getObject("read_at", OffsetDateTime.class);
                  if (readAt == null) {
                    node.putNull("readAt");
                  } else {
                    node.put("readAt", readAt.toInstant().toString());
                  }
                  node.put(
                      "createdAt",
                      rs.getObject("created_at", OffsetDateTime.class).toInstant().toString());
                  return new Row(UUID.fromString(rs.getString("id")), node);
                })
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      next = cursors.encode(List.of(), rows.get(rows.size() - 1).id(), fingerprint);
    }
    return new Page<>(rows.stream().map(Row::node).toList(), next);
  }

  @Transactional(readOnly = true)
  public long unreadCount() {
    return jdbc.sql(
            "SELECT count(*) FROM core.notifications WHERE recipient_user_id = :u AND channel = 'IN_APP'"
                + " AND read_at IS NULL")
        .param("u", CurrentUsers.require().id())
        .query(Long.class)
        .single();
  }

  /** Marks one of the caller's notifications read; reading it twice is fine. */
  @Transactional
  public void markRead(UUID id) {
    int touched =
        jdbc.sql(
                "UPDATE core.notifications SET status = 'READ', read_at = coalesce(read_at, now()), updated_at = now()"
                    + " WHERE id = :id AND recipient_user_id = :u AND channel = 'IN_APP'")
            .param("id", id)
            .param("u", CurrentUsers.require().id())
            .update();
    if (touched == 0) {
      throw ApiException.notFound();
    }
  }

  /** Marks all of the caller's unread notifications read; returns how many changed. */
  @Transactional
  public long markAllRead() {
    return jdbc.sql(
            "UPDATE core.notifications SET status = 'READ', read_at = now(), updated_at = now()"
                + " WHERE recipient_user_id = :u AND channel = 'IN_APP' AND read_at IS NULL")
        .param("u", CurrentUsers.require().id())
        .update();
  }

  /** Creates the notifications for one event: one row per recipient and channel, exactly once. */
  @Transactional(propagation = Propagation.MANDATORY)
  public int fanOut(UUID eventId, String eventType, JsonNode payload) {
    Routing routing = Routing.of(eventType);
    if (routing == null) {
      return 0;
    }
    List<UUID> recipients = new ArrayList<>();
    if (routing.permission() != null) {
      String[] roles = Routing.rolesWith(routing.permission());
      recipients.addAll(
          jdbc.sql(
                  "SELECT DISTINCT u.id FROM core.users u JOIN core.user_roles r ON r.user_id = u.id"
                      + " WHERE u.status = 'ACTIVE' AND r.role = ANY (:roles)")
              .param("roles", roles)
              .query((rs, n) -> UUID.fromString(rs.getString(1)))
              .list());
    } else {
      JsonNode user = payload.get("userId");
      if (user != null && user.isString()) {
        recipients.add(UUID.fromString(user.asString()));
      }
    }
    JsonNode actor = payload.get("actorId");
    if (actor != null && actor.isString() && recipients.size() > 1) {
      recipients.remove(UUID.fromString(actor.asString()));
    }
    int created = 0;
    String payloadText = json.writeValueAsString(payload);
    for (UUID recipient : recipients) {
      created += insert(eventId, recipient, "IN_APP", routing.template(), payloadText);
      if (routing.email()) {
        created += insert(eventId, recipient, "EMAIL", routing.template(), payloadText);
      }
    }
    return created;
  }

  private int insert(
      UUID eventId, UUID recipient, String channel, String template, String payload) {
    return jdbc.sql(
            "INSERT INTO core.notifications (id, tenant_id, recipient_user_id, channel, template_key, payload,"
                + " source_event_id) VALUES (:id, :tenant, :recipient, :channel, :template, CAST(:payload AS jsonb),"
                + " :event) ON CONFLICT DO NOTHING")
        .param("id", Ids.newId())
        .param("tenant", TenantContext.requireTenantId())
        .param("recipient", recipient)
        .param("channel", channel)
        .param("template", template)
        .param("payload", payload)
        .param("event", eventId)
        .update();
  }

  /**
   * Renders part ("subject" or "body") of a template; {name} placeholders come from the payload.
   */
  public String render(String templateKey, String part, JsonNode payload, @Nullable Locale locale) {
    String text =
        messages.getMessage(
            "notification." + templateKey + "." + part,
            null,
            templateKey,
            locale == null ? Locale.ENGLISH : locale);
    String out = text == null ? templateKey : text;
    for (String name : payload.propertyNames()) {
      JsonNode value = payload.get(name);
      if (value != null && (value.isString() || value.isNumber())) {
        // Payload values can carry user-entered text; line breaks would let a value add mail
        // headers (header injection) once the subject is sent by e-mail.
        out =
            out.replace(
                "{" + name + "}", value.asString().replaceAll("[\\r\\n\\u2028\\u2029]+", " "));
      }
    }
    return out;
  }

  /** Where an event goes: who gets it, with which template, and whether it is also e-mailed. */
  record Routing(@Nullable String permission, String template, boolean email) {

    static @Nullable Routing of(String eventType) {
      return switch (eventType) {
        case "payment.pending_verification.v1" ->
            new Routing("payments.verify", "PAYMENT_TO_VERIFY", false);
        case "receivable_adjustment.requested.v1" ->
            new Routing("receivables.adjust.approve", "RECEIVABLE_ADJUSTMENT_REQUESTED", true);
        case "stock_adjustment.requested.v1" ->
            new Routing("stock.adjust.approve", "STOCK_ADJUSTMENT_REQUESTED", true);
        case "return.requested.v1" -> new Routing("returns.approve", "RETURN_REQUESTED", false);
        case "order.on_hold.v1" -> new Routing("orders.approve", "ORDER_ON_HOLD", false);
        case "export.completed.v1" -> new Routing(null, "EXPORT_COMPLETED", false);
        default -> null;
      };
    }

    static String[] rolesWith(String permission) {
      return java.util.Arrays.stream(com.distributor.platform.common.security.Role.values())
          .filter(
              r -> com.distributor.platform.common.security.Permissions.of(r).contains(permission))
          .map(Enum::name)
          .toArray(String[]::new);
    }
  }
}
