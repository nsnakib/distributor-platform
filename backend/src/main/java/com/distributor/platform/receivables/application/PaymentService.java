package com.distributor.platform.receivables.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.messaging.Outbox;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.DataScopes;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.TenantContext;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Payments entered in the field (BE-6.05; D32). A driver or sales rep records the cash or cheque
 * they took from a retailer; it waits as PENDING_VERIFICATION with no ledger entry until the
 * Accountant confirms the handover (Sprint 7).
 */
@Service
public class PaymentService {

  private static final Set<String> FIELD_ALLOWED = Set.of("CASH", "CHEQUE");
  private static final Set<String> ALL_METHODS =
      Set.of("CASH", "CHEQUE", "BANK_TRANSFER", "MOBILE_WALLET");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final Documents documents;
  private final AuditWriter audit;
  private final Outbox outbox;
  private final Clock clock;

  public PaymentService(
      JdbcClient jdbc,
      JsonMapper json,
      Documents documents,
      AuditWriter audit,
      Outbox outbox,
      Clock clock) {
    this.jdbc = jdbc;
    this.json = json;
    this.documents = documents;
    this.audit = audit;
    this.outbox = outbox;
    this.clock = clock;
  }

  /**
   * A retailer tells the distributor they paid (BE-8.03): {amount, method, reference, paidOn}. The
   * payment waits as PENDING_VERIFICATION with no ledger entry until the Accountant confirms it.
   */
  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_PAYMENTS_SUBMIT + "')")
  @Transactional
  public ObjectNode submitPortal(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    UUID retailer = caller.retailerId();
    if (retailer == null) {
      throw ApiException.notFound();
    }
    List<FieldError> errors = new ArrayList<>();
    if (!body.isObject()) {
      throw ApiException.validation(
          FieldError.atPointer("", "INVALID_TYPE", "Send a JSON object."));
    }
    body.propertyNames().stream()
        .filter(n -> !Set.of("amount", "method", "reference", "paidOn").contains(n))
        .forEach(n ->
            errors.add(
                FieldError.atPointer("/" + n, "UNKNOWN_FIELD", "This field does not exist.")));
    long amount = -1;
    String currency = null;
    JsonNode money = body.get("amount");
    if (money == null || !money.isObject()) {
      errors.add(FieldError.atPointer("/amount", "REQUIRED", "Send {amountMinor, currency}."));
    } else {
      JsonNode minor = money.get("amountMinor");
      if (minor == null || !minor.isIntegralNumber() || !minor.canConvertToLong()) {
        errors.add(
            FieldError.atPointer("/amount/amountMinor", "INVALID_VALUE", "Use a whole number."));
      } else {
        amount = minor.asLong();
      }
      JsonNode cur = money.get("currency");
      if (cur == null || !cur.isString() || !cur.asString().matches("[A-Z]{3}")) {
        errors.add(
            FieldError.atPointer("/amount/currency", "INVALID_VALUE", "Use an ISO 4217 code."));
      } else {
        currency = cur.asString();
      }
    }
    String method = text(body, "method", 20, true, errors);
    if (method != null && !ALL_METHODS.contains(method)) {
      errors.add(FieldError.atPointer("/method", "INVALID_VALUE", "Use one of " + ALL_METHODS));
      method = null;
    }
    String reference = text(body, "reference", 120, true, errors);
    LocalDate paidOn = null;
    JsonNode paid = body.get("paidOn");
    if (paid == null || !paid.isString()) {
      errors.add(FieldError.atPointer("/paidOn", "REQUIRED", "Send the date, like 2026-12-16."));
    } else {
      try {
        paidOn = LocalDate.parse(paid.asString());
      } catch (java.time.format.DateTimeParseException e) {
        errors.add(
            FieldError.atPointer("/paidOn", "INVALID_FORMAT", "Use a date like 2026-12-16."));
      }
    }
    if (paidOn != null && paidOn.isAfter(documents.localDate(clock.instant()))) {
      errors.add(FieldError.atPointer("/paidOn", "INVALID_VALUE", "The date is in the future."));
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    if (amount <= 0) {
      throw new ApiException(ErrorCode.PAYMENT_AMOUNT_INVALID);
    }
    String tenantCurrency =
        jdbc.sql("SELECT currency FROM core.retailer_balances WHERE retailer_id = :r")
            .param("r", retailer)
            .query((rs, n) -> rs.getString(1).trim())
            .optional()
            .orElseThrow(ApiException::notFound);
    if (!tenantCurrency.equals(currency)) {
      throw new ApiException(ErrorCode.PAYMENT_AMOUNT_INVALID, "The currency is not the tenant's.");
    }
    UUID id = Ids.newId();
    String paymentNo = documents.paymentNo();
    try {
      jdbc.sql(
              "INSERT INTO core.payments (id, tenant_id, payment_no, retailer_id, method, amount_minor, currency, reference,"
                  + " paid_on, source, status, submitted_by, created_by, updated_by)"
                  + " VALUES (:id, :t, :no, :retailer, :method, :amount, :currency, :reference, :paidOn, 'PORTAL',"
                  + " 'PENDING_VERIFICATION', :actor, :actor, :actor)")
          .param("id", id)
          .param("t", TenantContext.requireTenantId())
          .param("no", paymentNo)
          .param("retailer", retailer)
          .param("method", method)
          .param("amount", amount)
          .param("currency", currency)
          .param("reference", reference)
          .param("paidOn", java.sql.Date.valueOf(Objects.requireNonNull(paidOn)))
          .param("actor", caller.id())
          .update();
    } catch (DuplicateKeyException e) {
      throw ApiException.validation(
          FieldError.atPointer(
              "/reference", "DUPLICATE", "This reference is already recorded for this method."));
    }
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "payment.submitted",
        "payment",
        id,
        null,
        Map.of(
            "retailerId",
            retailer.toString(),
            "method",
            Objects.requireNonNull(method),
            "amountMinor",
            amount),
        null,
        null);
    outbox.publish(
        "payment",
        id,
        "payment.pending_verification.v1",
        Map.of("actorId", caller.id().toString(), "paymentNo", paymentNo));
    return view(id);
  }

  @PreAuthorize("hasAuthority('" + Permissions.PAYMENTS_COLLECT + "')")
  @Transactional
  public ObjectNode collect(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    List<FieldError> errors = new ArrayList<>();
    if (!body.isObject()) {
      throw ApiException.validation(
          FieldError.atPointer("", "INVALID_TYPE", "Send a JSON object."));
    }
    body.propertyNames().stream()
        .filter(n ->
            !Set.of("retailerId", "amount", "method", "reference", "collectedAt", "tripId")
                .contains(n))
        .forEach(n ->
            errors.add(
                FieldError.atPointer("/" + n, "UNKNOWN_FIELD", "This field does not exist.")));
    UUID retailerId = uuid(body, "retailerId", true, errors);
    UUID tripId = uuid(body, "tripId", false, errors);
    long amount = -1;
    String currency = null;
    JsonNode money = body.get("amount");
    if (money == null || !money.isObject()) {
      errors.add(FieldError.atPointer("/amount", "REQUIRED", "Send {amountMinor, currency}."));
    } else {
      JsonNode minor = money.get("amountMinor");
      if (minor == null || !minor.isIntegralNumber() || !minor.canConvertToLong()) {
        errors.add(
            FieldError.atPointer("/amount/amountMinor", "INVALID_VALUE", "Use a whole number."));
      } else {
        amount = minor.asLong();
      }
      JsonNode cur = money.get("currency");
      if (cur == null || !cur.isString() || !cur.asString().matches("[A-Z]{3}")) {
        errors.add(
            FieldError.atPointer("/amount/currency", "INVALID_VALUE", "Use an ISO 4217 code."));
      } else {
        currency = cur.asString();
      }
    }
    String method = text(body, "method", 20, true, errors);
    if (method != null && !ALL_METHODS.contains(method)) {
      errors.add(FieldError.atPointer("/method", "INVALID_VALUE", "Use one of " + ALL_METHODS));
      method = null;
    }
    String reference = text(body, "reference", 120, false, errors);
    Instant collectedAt = null;
    JsonNode at = body.get("collectedAt");
    if (at == null || !at.isString()) {
      errors.add(FieldError.atPointer("/collectedAt", "REQUIRED", "Send a timestamp."));
    } else {
      try {
        collectedAt = OffsetDateTime.parse(at.asString()).toInstant();
      } catch (java.time.format.DateTimeParseException e) {
        errors.add(FieldError.atPointer("/collectedAt", "INVALID_FORMAT", "Use a timestamp."));
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    if (method == null || !FIELD_ALLOWED.contains(method)) {
      throw new ApiException(ErrorCode.PAYMENT_METHOD_NOT_ALLOWED);
    }
    if (amount <= 0) {
      throw new ApiException(ErrorCode.PAYMENT_AMOUNT_INVALID);
    }
    if ("CHEQUE".equals(method) && reference == null) {
      throw ApiException.validation(
          FieldError.atPointer("/reference", "REQUIRED", "Send the cheque number."));
    }
    UUID retailer = Objects.requireNonNull(retailerId);
    String tenantCurrency =
        jdbc.sql("SELECT currency FROM core.retailer_balances WHERE retailer_id = :r")
            .param("r", retailer)
            .query((rs, n) -> rs.getString(1).trim())
            .optional()
            .orElse(null);
    if (tenantCurrency == null || !retailerVisible(retailer, caller)) {
      throw ApiException.validation(
          FieldError.atPointer("/retailerId", "NOT_FOUND", "This retailer does not exist."));
    }
    if (!tenantCurrency.equals(currency)) {
      throw new ApiException(ErrorCode.PAYMENT_AMOUNT_INVALID, "The currency is not the tenant's.");
    }
    UUID trip = tripId != null ? ownTrip(tripId, caller) : openTrip(caller);
    UUID id = Ids.newId();
    String paymentNo = documents.paymentNo();
    try {
      jdbc.sql(
              "INSERT INTO core.payments (id, tenant_id, payment_no, retailer_id, method, amount_minor, currency, reference,"
                  + " paid_on, source, status, submitted_by, collected_by, trip_id, occurred_at, created_by, updated_by)"
                  + " VALUES (:id, :t, :no, :retailer, :method, :amount, :currency, :reference, :paidOn, 'FIELD',"
                  + " 'PENDING_VERIFICATION', :actor, :actor, :trip, :at, :actor, :actor)")
          .param("id", id)
          .param("t", TenantContext.requireTenantId())
          .param("no", paymentNo)
          .param("retailer", retailer)
          .param("method", method)
          .param("amount", amount)
          .param("currency", currency)
          .param("reference", reference)
          .param(
              "paidOn",
              java.sql.Date.valueOf(documents.localDate(Objects.requireNonNull(collectedAt))))
          .param("actor", caller.id())
          .param("trip", trip)
          .param("at", Timestamp.from(collectedAt))
          .update();
    } catch (DuplicateKeyException e) {
      throw ApiException.validation(
          FieldError.atPointer(
              "/reference", "DUPLICATE", "This reference is already recorded for this method."));
    }
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "payment.collected",
        "payment",
        id,
        null,
        Map.of(
            "retailerId",
            retailer.toString(),
            "method",
            Objects.requireNonNull(method),
            "amountMinor",
            amount),
        null,
        null);
    outbox.publish(
        "payment",
        id,
        "payment.pending_verification.v1",
        Map.of("actorId", caller.id().toString(), "paymentNo", paymentNo));
    return view(id);
  }

  public ObjectNode view(UUID id) {
    ObjectNode node = json.createObjectNode();
    if (jdbc.sql(
            "SELECT p.id, p.payment_no, p.retailer_id, p.source, p.status, p.amount_minor, p.currency, p.method, p.reference,"
                + " p.paid_on::text AS paid_on, p.collected_by, p.trip_id, p.occurred_at, p.created_at, p.version,"
                + " r.name AS retailer_name, cu.display_name AS collector_name, p.rejection_reason"
                + " FROM core.payments p JOIN core.retailers r ON r.id = p.retailer_id"
                + " LEFT JOIN core.users cu ON cu.id = p.collected_by WHERE p.id = :id")
        .param("id", id)
        .query((rs, n) -> {
          node.put("id", rs.getString("id"));
          node.put("paymentNo", rs.getString("payment_no"));
          node.put("retailerId", rs.getString("retailer_id"));
          node.put("retailerName", rs.getString("retailer_name"));
          node.put("source", rs.getString("source"));
          node.put("status", rs.getString("status"));
          ObjectNode amount = node.putObject("amount");
          amount.put("amountMinor", rs.getLong("amount_minor"));
          amount.put("currency", rs.getString("currency").trim());
          node.put("method", rs.getString("method"));
          nullable(node, "reference", rs.getString("reference"));
          node.put("paidOn", rs.getString("paid_on"));
          nullable(node, "collectedBy", rs.getString("collected_by"));
          nullable(node, "collectedByName", rs.getString("collector_name"));
          nullable(node, "rejectionReason", rs.getString("rejection_reason"));
          nullable(node, "tripId", rs.getString("trip_id"));
          OffsetDateTime occurred = rs.getObject("occurred_at", OffsetDateTime.class);
          nullable(node, "collectedAt", occurred == null ? null : occurred.toInstant().toString());
          node.put(
              "createdAt", rs.getObject("created_at", OffsetDateTime.class).toInstant().toString());
          node.put("version", rs.getLong("version"));
          return null;
        })
        .list()
        .isEmpty()) {
      throw ApiException.notFound();
    }
    return node;
  }

  /** Reps collect from their routes; drivers from retailers on their trips; the office from all. */
  private boolean retailerVisible(UUID retailer, CurrentUser caller) {
    if (DataScopes.seesAll(caller)) {
      return true;
    }
    if (caller.roles().contains(Role.SALES_REP)) {
      Where where = new Where().and("r.id = ?", retailer);
      Where routes = DataScopes.ownRoutes(caller, "r.route_id");
      if (routes != null) {
        where.merge(routes);
      }
      return jdbc.sql("SELECT EXISTS (SELECT 1 FROM core.retailers r WHERE " + where.sql() + ")")
          .params(where.params())
          .query(Boolean.class)
          .single();
    }
    return jdbc.sql(
            "SELECT EXISTS (SELECT 1 FROM core.deliveries d JOIN core.delivery_trips t ON t.id = d.trip_id"
                + " JOIN core.orders o ON o.id = d.order_id WHERE t.driver_id = :u AND o.retailer_id = :r)")
        .param("u", caller.id())
        .param("r", retailer)
        .query(Boolean.class)
        .single();
  }

  private UUID ownTrip(UUID tripId, CurrentUser caller) {
    return jdbc.sql(
            "SELECT id FROM core.delivery_trips WHERE id = :id AND driver_id = :u AND status IN ('DISPATCHED','RETURNED','CLOSED')")
        .param("id", tripId)
        .param("u", caller.id())
        .query((rs, n) -> UUID.fromString(rs.getString(1)))
        .optional()
        .orElseThrow(() ->
            ApiException.validation(
                FieldError.atPointer("/tripId", "NOT_FOUND", "This is not one of your trips.")));
  }

  /** The caller's trip on the road right now, if they are driving one. */
  private @Nullable UUID openTrip(CurrentUser caller) {
    return jdbc.sql(
            "SELECT id FROM core.delivery_trips WHERE driver_id = :u AND status IN ('DISPATCHED','RETURNED')"
                + " ORDER BY dispatched_at DESC LIMIT 1")
        .param("u", caller.id())
        .query((rs, n) -> UUID.fromString(rs.getString(1)))
        .optional()
        .orElse(null);
  }

  private static @Nullable UUID uuid(
      JsonNode body, String name, boolean required, List<FieldError> errors) {
    JsonNode node = body.get(name);
    if (node == null || node.isNull()) {
      if (required) {
        errors.add(FieldError.atPointer("/" + name, "REQUIRED", "This is required."));
      }
      return null;
    }
    try {
      return UUID.fromString(node.asString());
    } catch (IllegalArgumentException | UnsupportedOperationException e) {
      errors.add(FieldError.atPointer("/" + name, "INVALID_FORMAT", "Use an id."));
      return null;
    }
  }

  private static @Nullable String text(
      JsonNode body, String name, int max, boolean required, List<FieldError> errors) {
    JsonNode node = body.get(name);
    if (node == null || node.isNull() || (node.isString() && node.asString().isBlank())) {
      if (required) {
        errors.add(FieldError.atPointer("/" + name, "REQUIRED", "This is required."));
      }
      return null;
    }
    if (!node.isString() || node.asString().length() > max) {
      errors.add(FieldError.atPointer("/" + name, "LENGTH", "Use up to " + max + " characters."));
      return null;
    }
    return node.asString().trim();
  }

  private static void nullable(ObjectNode node, String name, @Nullable String value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value);
    }
  }
}
