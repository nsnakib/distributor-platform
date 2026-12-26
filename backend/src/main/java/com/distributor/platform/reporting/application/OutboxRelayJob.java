package com.distributor.platform.reporting.application;

import com.distributor.platform.common.jobs.TenantJobRunner;
import com.distributor.platform.common.messaging.EmailSender;
import io.micrometer.core.instrument.MeterRegistry;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import javax.sql.DataSource;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceUtils;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The outbox relay (BE-7.05; D13): turns stored events into notifications and sends the e-mails. An
 * event that fails is retried with a growing delay; after {@link #MAX_ATTEMPTS} it stays in the
 * outbox as a dead letter (published_at null, last_error set), is logged at error level and counted
 * in the metric {@code outbox.dead_letters}. Runs per tenant through the app role under row-level
 * security, so one tenant's events never touch another's.
 */
@Component
public class OutboxRelayJob {

  private static final Logger LOG = LoggerFactory.getLogger(OutboxRelayJob.class);
  static final String NAME = "outbox-relay";
  static final int MAX_ATTEMPTS = 8;
  static final int MAX_EMAIL_ATTEMPTS = 5;
  private static final int BATCH = 100;

  private final TenantJobRunner runner;
  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final NotificationService notifications;
  private final DispatchSmsService dispatchSms;
  private final EmailSender email;
  private final MeterRegistry meters;
  private final DataSource dataSource;

  public OutboxRelayJob(
      TenantJobRunner runner,
      JdbcClient jdbc,
      JsonMapper json,
      NotificationService notifications,
      DispatchSmsService dispatchSms,
      EmailSender email,
      MeterRegistry meters,
      DataSource dataSource) {
    this.runner = runner;
    this.jdbc = jdbc;
    this.json = json;
    this.notifications = notifications;
    this.dispatchSms = dispatchSms;
    this.email = email;
    this.meters = meters;
    this.dataSource = dataSource;
  }

  @Scheduled(
      fixedDelayString = "${app.jobs.outbox-relay-delay:PT5S}",
      initialDelayString = "${app.jobs.outbox-relay-initial-delay:PT10S}")
  @SchedulerLock(name = NAME, lockAtMostFor = "PT5M", lockAtLeastFor = "PT1S")
  public void run() {
    runner.forEachTenant(NAME, tenant -> relayTenant());
  }

  /** One tenant's pass, inside its tenant transaction; returns events handled. */
  public int relayTenant() {
    record Event(UUID id, String type, String payload, int attempts) {}
    List<Event> events =
        jdbc.sql(
                "SELECT id, event_type, payload::text AS payload, attempts FROM core.outbox_events"
                    + " WHERE published_at IS NULL AND available_at <= now() AND attempts < :max ORDER BY id"
                    + " LIMIT "
                    + BATCH
                    + " FOR UPDATE SKIP LOCKED")
            .param("max", MAX_ATTEMPTS)
            .query((rs, n) ->
                new Event(
                    UUID.fromString(rs.getString("id")),
                    rs.getString("event_type"),
                    rs.getString("payload"),
                    rs.getInt("attempts")))
            .list();
    for (Event event : events) {
      try {
        inSavepoint(() -> {
          JsonNode payload = json.readTree(event.payload());
          notifications.fanOut(event.id(), event.type(), payload);
          if (event.type().equals("trip.dispatched.v1")) {
            dispatchSms.enqueue(payload);
          }
          jdbc.sql("UPDATE core.outbox_events SET published_at = now() WHERE id = :id")
              .param("id", event.id())
              .update();
        });
      } catch (RuntimeException e) {
        int attempts = event.attempts() + 1;
        long delaySeconds = Math.min(3600L, 30L << Math.min(attempts, 7));
        jdbc.sql(
                "UPDATE core.outbox_events SET attempts = :attempts, last_error = :error,"
                    + " available_at = now() + make_interval(secs => :delay) WHERE id = :id")
            .param("attempts", attempts)
            .param("error", String.valueOf(e.getMessage()))
            .param("delay", delaySeconds)
            .param("id", event.id())
            .update();
        if (attempts >= MAX_ATTEMPTS) {
          LOG.error(
              "Outbox event {} ({}) is a dead letter after {} attempts",
              event.id(),
              event.type(),
              attempts,
              e);
          meters.counter("outbox.dead_letters").increment();
        } else {
          LOG.warn("Outbox event {} failed (attempt {}); will retry", event.id(), attempts, e);
        }
      }
    }
    sendEmails();
    dispatchSms.sendPending();
    return events.size();
  }

  /** Runs the work behind a savepoint so a failure undoes only its own writes. */
  private void inSavepoint(Runnable work) {
    Connection connection = DataSourceUtils.getConnection(dataSource);
    try {
      Savepoint savepoint = connection.setSavepoint();
      try {
        work.run();
        connection.releaseSavepoint(savepoint);
      } catch (RuntimeException e) {
        connection.rollback(savepoint);
        throw e;
      }
    } catch (SQLException e) {
      throw new IllegalStateException(e);
    } finally {
      DataSourceUtils.releaseConnection(connection, dataSource);
    }
  }

  private void sendEmails() {
    record Mail(UUID id, String to, String locale, String template, String payload, int attempts) {}
    List<Mail> pending =
        jdbc.sql(
                "SELECT n.id, u.email::text AS email, u.locale, n.template_key, n.payload::text AS payload, n.attempts"
                    + " FROM core.notifications n JOIN core.users u ON u.id = n.recipient_user_id"
                    + " WHERE n.channel = 'EMAIL' AND n.status = 'PENDING' AND u.email IS NOT NULL"
                    + " ORDER BY n.id LIMIT 50 FOR UPDATE OF n SKIP LOCKED")
            .query((rs, n) ->
                new Mail(
                    UUID.fromString(rs.getString("id")),
                    rs.getString("email"),
                    rs.getString("locale"),
                    rs.getString("template_key"),
                    rs.getString("payload"),
                    rs.getInt("attempts")))
            .list();
    for (Mail mail : pending) {
      JsonNode payload = json.readTree(mail.payload());
      Locale locale = mail.locale() == null ? Locale.ENGLISH : Locale.forLanguageTag(mail.locale());
      try {
        email.send(
            mail.to(),
            notifications.render(mail.template(), "subject", payload, locale),
            notifications.render(mail.template(), "body", payload, locale));
        jdbc.sql(
                "UPDATE core.notifications SET status = 'SENT', sent_at = now(), attempts = attempts + 1,"
                    + " updated_at = now() WHERE id = :id")
            .param("id", mail.id())
            .update();
      } catch (RuntimeException e) {
        int attempts = mail.attempts() + 1;
        jdbc.sql(
                "UPDATE core.notifications SET status = :status, attempts = :attempts, last_error = :error,"
                    + " updated_at = now() WHERE id = :id")
            .param("status", attempts >= MAX_EMAIL_ATTEMPTS ? "FAILED" : "PENDING")
            .param("attempts", attempts)
            .param("error", String.valueOf(e.getMessage()))
            .param("id", mail.id())
            .update();
        LOG.warn("E-mail notification {} failed (attempt {})", mail.id(), attempts, e);
      }
    }
  }
}
