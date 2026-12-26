package com.distributor.platform.fulfilment.application;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.error.ProblemWriter;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.idempotency.Idempotency;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.receivables.application.PaymentService;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Offline batch sync (BE-6.01; D9, D59). Actions are applied in occurredAt order (ties by
 * sequence), each in its own transaction and behind its own idempotency key, so a batch that is
 * sent twice, or half-applied and resent, never applies an action twice. The server's state wins:
 * an action the server can no longer accept is REJECTED with the reason and the current state of
 * the delivery, and the app drops it and tells the driver.
 */
@Service
public class DeliverySyncService {

  private static final org.slf4j.Logger LOG =
      org.slf4j.LoggerFactory.getLogger(DeliverySyncService.class);
  static final int MAX_ACTIONS = 100;
  private static final Set<String> TYPES = Set.of("CONFIRM", "FAIL", "RETURN", "COLLECT");
  private static final Set<String> ENVELOPE =
      Set.of("idempotencyKey", "sequence", "type", "deliveryId", "deviceId");
  private static final Duration KEY_TTL = Duration.ofDays(7);

  private record Action(
      int index,
      @Nullable String key,
      @Nullable Integer sequence,
      @Nullable String type,
      @Nullable UUID deliveryId,
      @Nullable Instant occurredAt,
      JsonNode raw) {}

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final Clock clock;
  private final DeliveryService deliveries;
  private final PaymentService payments;
  private final ProblemWriter problems;
  private final TransactionTemplate tx;

  public DeliverySyncService(
      JdbcClient jdbc,
      JsonMapper json,
      Clock clock,
      DeliveryService deliveries,
      PaymentService payments,
      ProblemWriter problems,
      PlatformTransactionManager manager) {
    this.jdbc = jdbc;
    this.json = json;
    this.clock = clock;
    this.deliveries = deliveries;
    this.payments = payments;
    this.problems = problems;
    this.tx = new TransactionTemplate(manager);
  }

  @PreAuthorize("hasAuthority('" + Permissions.DELIVERIES_PERFORM + "')")
  public ObjectNode sync(JsonNode body, HttpServletRequest request) {
    CurrentUser caller = CurrentUsers.require();
    List<FieldError> errors = new ArrayList<>();
    Inputs.object(body, "", Set.of("deviceId", "actions"), errors);
    JsonNode array = body.isObject() ? body.get("actions") : null;
    if (array != null && array.isArray() && array.size() > MAX_ACTIONS) {
      throw new ApiException(ErrorCode.SYNC_BATCH_TOO_LARGE);
    }
    if (array == null || !array.isArray() || array.isEmpty()) {
      errors.add(
          FieldError.atPointer(
              "/actions", "INVALID_VALUE", "Send 1 to " + MAX_ACTIONS + " actions."));
    }
    Inputs.throwIf(errors);
    Instant receivedAt = clock.instant();
    JsonNode list = Objects.requireNonNull(array);
    List<Action> actions = new ArrayList<>();
    for (int i = 0; i < list.size(); i++) {
      actions.add(parse(i, list.get(i)));
    }
    actions.sort(
        Comparator.comparing((Action a) -> a.occurredAt() == null ? Instant.MAX : a.occurredAt())
            .thenComparingInt(a -> a.sequence() == null ? Integer.MAX_VALUE : a.sequence())
            .thenComparingInt(Action::index));
    ObjectNode out = json.createObjectNode();
    out.put("receivedAt", receivedAt.toString());
    ArrayNode results = out.putArray("results");
    for (Action action : actions) {
      results.add(apply(action, caller, receivedAt, request));
    }
    return out;
  }

  private Action parse(int index, JsonNode raw) {
    String key = text(raw, "idempotencyKey");
    String type = text(raw, "type");
    String delivery = text(raw, "deliveryId");
    String at = text(raw, "occurredAt");
    JsonNode sequence = raw.isObject() ? raw.get("sequence") : null;
    UUID deliveryId = null;
    if (delivery != null) {
      try {
        deliveryId = UUID.fromString(delivery);
      } catch (IllegalArgumentException e) {
        // reported when the action is applied
      }
    }
    Instant occurred = null;
    if (at != null) {
      try {
        occurred = java.time.OffsetDateTime.parse(at).toInstant();
      } catch (java.time.format.DateTimeParseException e) {
        // reported when the action is applied
      }
    }
    return new Action(
        index,
        key,
        sequence != null && sequence.isIntegralNumber() && sequence.canConvertToInt()
            ? sequence.asInt()
            : null,
        type,
        deliveryId,
        occurred,
        raw);
  }

  private ObjectNode apply(
      Action action, CurrentUser caller, Instant receivedAt, HttpServletRequest request) {
    ObjectNode result = json.createObjectNode();
    result.put("idempotencyKey", action.key());
    List<FieldError> errors = new ArrayList<>();
    if (!action.raw().isObject()) {
      return rejected(
          result,
          ApiException.validation(
              FieldError.atPointer(
                  "/actions/" + action.index(), "INVALID_TYPE", "Send an object.")),
          null,
          request);
    }
    if (action.key() == null || action.key().length() > 100) {
      errors.add(
          FieldError.atPointer(
              "/idempotencyKey", "INVALID_VALUE", "Send a key of 1 to 100 characters."));
    }
    if (action.type() == null || !TYPES.contains(action.type())) {
      errors.add(FieldError.atPointer("/type", "INVALID_VALUE", "Use one of " + TYPES));
    }
    if (action.occurredAt() == null) {
      errors.add(
          FieldError.atPointer(
              "/occurredAt", "INVALID_FORMAT", "Send the time the action happened."));
    }
    boolean needsDelivery = action.type() != null && !"COLLECT".equals(action.type());
    if (needsDelivery && action.deliveryId() == null) {
      errors.add(FieldError.atPointer("/deliveryId", "INVALID_FORMAT", "Send the delivery id."));
    }
    if (!errors.isEmpty()) {
      return rejected(
          result, ApiException.validation(errors.toArray(FieldError[]::new)), null, request);
    }
    String type = java.util.Objects.requireNonNull(action.type());
    String key = java.util.Objects.requireNonNull(action.key());
    UUID deliveryId = action.deliveryId();
    ObjectNode payload = ((ObjectNode) action.raw()).deepCopy();
    ENVELOPE.forEach(payload::remove);
    if (type.equals("COLLECT")) {
      payload.remove("occurredAt");
      payload.put("collectedAt", java.util.Objects.requireNonNull(action.occurredAt()).toString());
    }
    String path =
        switch (type) {
          case "CONFIRM" -> "/api/v1/deliveries/" + deliveryId + "/confirm";
          case "FAIL" -> "/api/v1/deliveries/" + deliveryId + "/fail";
          case "RETURN" -> "/api/v1/deliveries/" + deliveryId + "/returns";
          default -> "/api/v1/payments/collections";
        };
    byte[] hash = Idempotency.fingerprint(payload);
    UUID tripId = deliveryId == null ? ownTrip(payload, caller) : tripOf(deliveryId);
    Begin begin;
    try {
      begin =
          begin(
              key,
              caller.id(),
              path,
              hash,
              type,
              tripId,
              deliveryId,
              java.util.Objects.requireNonNull(action.occurredAt()),
              receivedAt);
    } catch (DuplicateKeyException e) {
      return retry(result, "The same action is being processed.");
    }
    switch (begin.kind()) {
      case REUSED -> {
        return rejected(
            result, new ApiException(ErrorCode.IDEMPOTENCY_KEY_REUSED), deliveryId, request);
      }
      case IN_PROGRESS -> {
        return retry(result, "The same action is still being processed.");
      }
      case REPLAY -> {
        ObjectNode stored = java.util.Objects.requireNonNull(begin.stored());
        stored.put("outcome", "DUPLICATE");
        return stored;
      }
      default -> {
        // fresh: apply below
      }
    }
    try {
      ObjectNode done =
          java.util.Objects.requireNonNull(
              tx.execute(status -> run(type, deliveryId, payload, result)));
      complete(key, done, resourceOf(done));
      return done;
    } catch (ApiException e) {
      forget(key);
      return rejected(result, e, deliveryId, request);
    } catch (AccessDeniedException e) {
      forget(key);
      return rejected(result, new ApiException(ErrorCode.PERMISSION_DENIED), deliveryId, request);
    } catch (RuntimeException e) {
      LOG.warn("Delivery action {} could not be applied", key, e);
      forget(key);
      return retry(result, "The server could not apply this action; it will be retried.");
    }
  }

  private ObjectNode run(
      String type, @Nullable UUID deliveryId, ObjectNode payload, ObjectNode result) {
    result.put("outcome", "APPLIED");
    result.put("httpStatus", 200);
    switch (type) {
      case "CONFIRM", "FAIL" -> {
        UUID id = java.util.Objects.requireNonNull(deliveryId);
        ObjectNode view =
            type.equals("CONFIRM") ? deliveries.confirm(id, payload) : deliveries.fail(id, payload);
        delivery(result, view);
        result.set("orderStatus", view.get("orderStatus"));
        JsonNode invoice = view.get("invoice");
        if (invoice != null && !invoice.isNull()) {
          result.set("invoice", invoice);
        }
      }
      case "RETURN" -> {
        UUID id = java.util.Objects.requireNonNull(deliveryId);
        ObjectNode created = deliveries.recordReturn(id, payload);
        result.put("httpStatus", 201);
        result.put("returnId", created.get("id").asString());
        result.put("returnNo", created.get("returnNo").asString());
      }
      default -> {
        ObjectNode payment = payments.collect(payload);
        result.put("httpStatus", 201);
        result.put("paymentId", payment.get("id").asString());
        result.put("paymentStatus", payment.get("status").asString());
      }
    }
    return result;
  }

  private static void delivery(ObjectNode result, ObjectNode view) {
    ObjectNode node = result.putObject("delivery");
    node.put("id", view.get("id").asString());
    node.put("status", view.get("status").asString());
    node.put("version", view.get("version").asLong());
  }

  private static @Nullable UUID resourceOf(ObjectNode done) {
    for (String name : List.of("returnId", "paymentId")) {
      JsonNode node = done.get(name);
      if (node != null && node.isString()) {
        return UUID.fromString(node.asString());
      }
    }
    JsonNode delivery = done.get("delivery");
    return delivery == null ? null : UUID.fromString(delivery.get("id").asString());
  }

  private ObjectNode rejected(
      ObjectNode result, ApiException e, @Nullable UUID deliveryId, HttpServletRequest request) {
    result.put("outcome", "REJECTED");
    result.put("httpStatus", e.code().status().value());
    result.set("problem", json.valueToTree(problems.problem(e, request)));
    if (deliveryId != null) {
      tx.executeWithoutResult(status ->
          jdbc.sql("SELECT id, status, trip_id FROM core.deliveries WHERE id = :id")
              .param("id", deliveryId)
              .query((rs, n) -> {
                ObjectNode state = result.putObject("serverState");
                state.put("id", rs.getString("id"));
                state.put("status", rs.getString("status"));
                state.put("tripId", rs.getString("trip_id"));
                return null;
              })
              .optional());
    }
    return result;
  }

  private ObjectNode retry(ObjectNode result, String detail) {
    result.put("outcome", "RETRY");
    result.put("httpStatus", 503);
    result.put("detail", detail);
    return result;
  }

  private static @Nullable String text(JsonNode raw, String name) {
    JsonNode node = raw.isObject() ? raw.get(name) : null;
    return node != null && node.isString() ? node.asString() : null;
  }

  // ------------------------------------------------------------------------------------------
  // The action log: one idempotency_keys row per action
  // ------------------------------------------------------------------------------------------

  private enum Kind {
    FRESH,
    REPLAY,
    REUSED,
    IN_PROGRESS
  }

  private record Begin(Kind kind, @Nullable ObjectNode stored) {}

  private @Nullable UUID tripOf(UUID deliveryId) {
    return tx.execute(status ->
        jdbc.sql("SELECT trip_id FROM core.deliveries WHERE id = :id")
            .param("id", deliveryId)
            .query((rs, n) -> UUID.fromString(rs.getString(1)))
            .optional()
            .orElse(null));
  }

  /** A collection carries its trip only when the app names one. */
  private @Nullable UUID ownTrip(ObjectNode payload, CurrentUser caller) {
    JsonNode node = payload.get("tripId");
    try {
      UUID id = node != null && node.isString() ? UUID.fromString(node.asString()) : null;
      if (id == null) {
        return null;
      }
      return tx.execute(status ->
          jdbc.sql("SELECT id FROM core.delivery_trips WHERE id = :id AND driver_id = :u")
              .param("id", id)
              .param("u", caller.id())
              .query((rs, n) -> UUID.fromString(rs.getString(1)))
              .optional()
              .orElse(null));
    } catch (IllegalArgumentException e) {
      return null;
    }
  }

  private Begin begin(
      String key,
      UUID user,
      String path,
      byte[] hash,
      String type,
      @Nullable UUID tripId,
      @Nullable UUID deliveryId,
      Instant occurredAt,
      Instant receivedAt) {
    return java.util.Objects.requireNonNull(
        tx.execute(status -> {
          Optional<Object[]> existing =
              jdbc.sql(
                      "SELECT user_id, request_path, request_hash, status, response_body::text AS body,"
                          + " expires_at < now() AS expired, id FROM core.idempotency_keys WHERE idem_key = :key FOR UPDATE")
                  .param("key", key)
                  .query((rs, n) ->
                      new Object[] {
                        UUID.fromString(rs.getString("user_id")),
                        rs.getString("request_path"),
                        HexFormat.of().formatHex(rs.getBytes("request_hash")),
                        rs.getString("status"),
                        rs.getString("body"),
                        rs.getBoolean("expired"),
                        UUID.fromString(rs.getString("id"))
                      })
                  .optional();
          if (existing.isPresent() && (Boolean) existing.get()[5]) {
            jdbc.sql("DELETE FROM core.idempotency_keys WHERE id = :id")
                .param("id", (UUID) existing.get()[6])
                .update();
            existing = Optional.empty();
          }
          if (existing.isPresent()) {
            Object[] row = existing.get();
            if (!row[0].equals(user)
                || !row[1].equals(path)
                || !row[2].equals(HexFormat.of().formatHex(hash))) {
              return new Begin(Kind.REUSED, null);
            }
            if (!row[3].equals("COMPLETED") || row[4] == null) {
              return new Begin(Kind.IN_PROGRESS, null);
            }
            return new Begin(Kind.REPLAY, (ObjectNode) json.readTree((String) row[4]));
          }
          boolean scoped = tripId != null;
          jdbc.sql(
                  "INSERT INTO core.idempotency_keys (id, tenant_id, idem_key, user_id, scope, action_type, delivery_id,"
                      + " trip_id, occurred_at, received_at, request_method, request_path, request_hash, expires_at)"
                      + " VALUES (:id, :t, :key, :user, :scope, :type, :delivery, :trip, :occurred, :received, 'POST',"
                      + " :path, :hash, :expires)")
              .param("id", Ids.newId())
              .param("t", TenantContext.requireTenantId())
              .param("key", key)
              .param("user", user)
              .param("scope", scoped ? "DELIVERY_ACTION" : "API")
              .param("type", scoped ? type : null)
              .param("delivery", scoped ? deliveryId : null)
              .param("trip", scoped ? tripId : null)
              .param("occurred", scoped ? Timestamp.from(occurredAt) : null)
              .param("received", scoped ? Timestamp.from(receivedAt) : null)
              .param("path", path)
              .param("hash", hash)
              .param("expires", Timestamp.from(clock.instant().plus(KEY_TTL)))
              .update();
          return new Begin(Kind.FRESH, null);
        }));
  }

  private void complete(String key, ObjectNode result, @Nullable UUID resource) {
    tx.executeWithoutResult(status ->
        jdbc.sql(
                "UPDATE core.idempotency_keys SET status = 'COMPLETED', response_status = :status,"
                    + " response_body = CAST(:body AS jsonb), resource_id = :resource, updated_at = now()"
                    + " WHERE idem_key = :key")
            .param("status", result.get("httpStatus").asInt())
            .param("body", result.toString())
            .param("resource", resource)
            .param("key", key)
            .update());
  }

  private void forget(String key) {
    tx.executeWithoutResult(status ->
        jdbc.sql(
                "DELETE FROM core.idempotency_keys WHERE idem_key = :key AND status = 'IN_PROGRESS'")
            .param("key", key)
            .update());
  }
}
