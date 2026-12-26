package com.distributor.platform.reporting.application;

import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.messaging.SmsSender;
import com.distributor.platform.common.tenant.TenantContext;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Optional "order on its way" SMS to retailers (BE-7.05; D31, D41): off unless the tenant turned on
 * dispatch SMS. A dispatched trip queues one message per order whose retailer has a phone; the
 * relay job sends them, within the tenant's daily SMS cap (messages over the cap fail with a clear
 * reason rather than run up spend).
 */
@Service
public class DispatchSmsService {

  private static final Logger LOG = LoggerFactory.getLogger(DispatchSmsService.class);
  static final String TEMPLATE = "ORDER_DISPATCHED";
  static final int MAX_ATTEMPTS = 3;
  private static final int BATCH = 50;

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final NotificationService templates;
  private final SmsSender sms;
  private final Clock clock;

  public DispatchSmsService(
      JdbcClient jdbc, JsonMapper json, NotificationService templates, SmsSender sms, Clock clock) {
    this.jdbc = jdbc;
    this.json = json;
    this.templates = templates;
    this.sms = sms;
    this.clock = clock;
  }

  /** Queues the messages for a dispatched trip; returns how many were queued. */
  @Transactional(propagation = Propagation.MANDATORY)
  public int enqueue(JsonNode payload) {
    JsonNode trip = payload.get("tripId");
    if (trip == null || !trip.isString()) {
      return 0;
    }
    boolean enabled =
        jdbc.sql("SELECT dispatch_sms_enabled FROM core.tenant_settings")
            .query(Boolean.class)
            .optional()
            .orElse(false);
    if (!enabled) {
      return 0;
    }
    record Stop(UUID retailer, UUID order, String phone, String orderNo, String date) {}
    List<Stop> stops =
        jdbc.sql(
                "SELECT o.retailer_id, o.id AS order_id, r.phone_e164, o.order_no, t.trip_date::text AS trip_date"
                    + " FROM core.deliveries d JOIN core.orders o ON o.id = d.order_id"
                    + " JOIN core.retailers r ON r.id = o.retailer_id JOIN core.delivery_trips t ON t.id = d.trip_id"
                    + " WHERE d.trip_id = :trip AND r.phone_e164 IS NOT NULL AND o.order_no IS NOT NULL")
            .param("trip", UUID.fromString(trip.asString()))
            .query((rs, n) ->
                new Stop(
                    UUID.fromString(rs.getString("retailer_id")),
                    UUID.fromString(rs.getString("order_id")),
                    rs.getString("phone_e164"),
                    rs.getString("order_no"),
                    rs.getString("trip_date")))
            .list();
    Locale locale =
        Locale.forLanguageTag(
            jdbc.sql("SELECT locale FROM core.tenants WHERE id = :t")
                .param("t", TenantContext.requireTenantId())
                .query(String.class)
                .single());
    int queued = 0;
    for (Stop stop : stops) {
      JsonNode data =
          json.createObjectNode().put("orderNo", stop.orderNo()).put("date", stop.date());
      String body = templates.render(TEMPLATE, "body", data, locale);
      queued +=
          jdbc.sql(
                  "INSERT INTO core.sms_messages (id, tenant_id, retailer_id, order_id, phone_e164, template_key, body)"
                      + " VALUES (:id, :t, :retailer, :order, :phone, :template, :body) ON CONFLICT DO NOTHING")
              .param("id", Ids.newId())
              .param("t", TenantContext.requireTenantId())
              .param("retailer", stop.retailer())
              .param("order", stop.order())
              .param("phone", stop.phone())
              .param("template", TEMPLATE)
              .param("body", body)
              .update();
    }
    return queued;
  }

  /** Sends queued messages in the tenant's transaction; failures are recorded, never thrown. */
  @Transactional(propagation = Propagation.MANDATORY)
  public int sendPending() {
    record Pending(UUID id, String phone, String body, int attempts) {}
    List<Pending> pending =
        jdbc.sql(
                "SELECT id, phone_e164, body, attempts FROM core.sms_messages WHERE status = 'PENDING'"
                    + " ORDER BY created_at, id LIMIT "
                    + BATCH
                    + " FOR UPDATE SKIP LOCKED")
            .query((rs, n) ->
                new Pending(
                    UUID.fromString(rs.getString("id")),
                    rs.getString("phone_e164"),
                    rs.getString("body"),
                    rs.getInt("attempts")))
            .list();
    if (pending.isEmpty()) {
      return 0;
    }
    long cap =
        jdbc.sql("SELECT sms_daily_cap_count FROM core.tenant_settings")
            .query(Integer.class)
            .optional()
            .orElse(500);
    ZoneId zone =
        ZoneId.of(
            jdbc.sql("SELECT time_zone FROM core.tenants WHERE id = :t")
                .param("t", TenantContext.requireTenantId())
                .query(String.class)
                .single());
    Instant now = clock.instant();
    Instant dayStart = LocalDate.ofInstant(now, zone).atStartOfDay(zone).toInstant();
    long sentToday =
        jdbc.sql(
                "SELECT count(*) FROM core.sms_messages WHERE status = 'SENT' AND sent_at >= :from")
            .param("from", java.sql.Timestamp.from(dayStart))
            .query(Long.class)
            .single();
    int sent = 0;
    for (Pending message : pending) {
      if (sentToday >= cap) {
        fail(message.id(), message.attempts() + 1, true, "DAILY_CAP_REACHED");
        continue;
      }
      try {
        SmsSender.Receipt receipt = sms.send(message.phone(), message.body());
        jdbc.sql(
                "UPDATE core.sms_messages SET status = 'SENT', sent_at = now(), attempts = attempts + 1,"
                    + " provider = :provider, provider_message_id = :mid, updated_at = now() WHERE id = :id")
            .param("provider", receipt.provider())
            .param("mid", receipt.messageId())
            .param("id", message.id())
            .update();
        sentToday++;
        sent++;
      } catch (RuntimeException e) {
        LOG.warn("Dispatch SMS {} failed (attempt {})", message.id(), message.attempts() + 1, e);
        fail(
            message.id(),
            message.attempts() + 1,
            message.attempts() + 1 >= MAX_ATTEMPTS,
            String.valueOf(e.getMessage()));
      }
    }
    return sent;
  }

  private void fail(UUID id, int attempts, boolean permanent, String error) {
    jdbc.sql(
            "UPDATE core.sms_messages SET status = :status, attempts = :attempts, last_error = :error,"
                + " updated_at = now() WHERE id = :id")
        .param("status", permanent ? "FAILED" : "PENDING")
        .param("attempts", attempts)
        .param("error", error)
        .param("id", id)
        .update();
  }
}
