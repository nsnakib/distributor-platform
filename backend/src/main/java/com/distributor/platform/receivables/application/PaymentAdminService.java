package com.distributor.platform.receivables.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.DataScopes;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.ETags;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.time.Clock;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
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
import tools.jackson.databind.node.ObjectNode;

/**
 * The office side of payments (BE-7.01): the Accountant records a payment (posted at once), and
 * verifies or rejects the ones that wait (portal references and driver collections). A payment
 * touches the ledger only when it becomes VERIFIED; a verifier is never the person who collected or
 * submitted it.
 */
@Service
public class PaymentAdminService {

  private static final Set<String> LIST_PARAMS =
      Set.of("status", "retailerId", "method", "source", "collectedById", "limit", "cursor");
  private static final Set<String> METHODS =
      Set.of("CASH", "CHEQUE", "BANK_TRANSFER", "MOBILE_WALLET");

  private final JdbcClient jdbc;
  private final KeysetCursor cursors;
  private final ReceivableLedger ledger;
  private final Documents documents;
  private final PaymentService payments;
  private final AuditWriter audit;
  private final Clock clock;

  public PaymentAdminService(
      JdbcClient jdbc,
      KeysetCursor cursors,
      ReceivableLedger ledger,
      Documents documents,
      PaymentService payments,
      AuditWriter audit,
      Clock clock) {
    this.jdbc = jdbc;
    this.cursors = cursors;
    this.ledger = ledger;
    this.documents = documents;
    this.payments = payments;
    this.audit = audit;
    this.clock = clock;
  }

  // ------------------------------------------------------------------------------------------
  // Reads
  // ------------------------------------------------------------------------------------------

  @PreAuthorize(
      "hasAnyAuthority('"
          + Permissions.RECEIVABLES_READ
          + "','"
          + Permissions.PORTAL_ACCOUNT_READ
          + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    List<FieldError> unknown = new ArrayList<>();
    params.keySet().stream()
        .filter(n -> !LIST_PARAMS.contains(n))
        .forEach(n ->
            unknown.add(FieldError.atParameter(n, "UNKNOWN_FIELD", "This filter does not exist.")));
    if (!unknown.isEmpty()) {
      throw ApiException.validation(unknown.toArray(FieldError[]::new));
    }
    int limit;
    try {
      limit =
          Limits.pageSize(
              params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
    Where where = scope(CurrentUsers.require());
    choice(
        params,
        "status",
        Set.of("PENDING_VERIFICATION", "VERIFIED", "REJECTED"),
        "p.status",
        where);
    choice(params, "method", METHODS, "p.method", where);
    choice(params, "source", Set.of("ACCOUNTANT", "PORTAL", "FIELD"), "p.source", where);
    uuid(params, "retailerId", "p.retailer_id", where);
    uuid(params, "collectedById", "p.collected_by", where);
    String fingerprint =
        "payments|"
            + params.entrySet().stream()
                .filter(e -> !e.getKey().equals("cursor") && !e.getKey().equals("limit"))
                .sorted(Map.Entry.comparingByKey())
                .toList();
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      where.and("p.id < ?", cursors.decode(cursor, fingerprint, 0).id());
    }
    List<UUID> ids =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT p.id FROM core.payments p JOIN core.retailers r ON r.id = p.retailer_id WHERE "
                        + where.sql()
                        + " ORDER BY p.id DESC LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> UUID.fromString(rs.getString("id")))
                .list());
    String next = null;
    if (ids.size() > limit) {
      ids.subList(limit, ids.size()).clear();
      next = cursors.encode(List.of(), ids.get(ids.size() - 1), fingerprint);
    }
    return new Page<>(ids.stream().map(payments::view).toList(), next);
  }

  @PreAuthorize(
      "hasAnyAuthority('"
          + Permissions.RECEIVABLES_READ
          + "','"
          + Permissions.PORTAL_ACCOUNT_READ
          + "')")
  @Transactional(readOnly = true)
  public ObjectNode get(UUID id) {
    Where where = scope(CurrentUsers.require()).and("p.id = ?", id);
    boolean found =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.payments p JOIN core.retailers r ON r.id = p.retailer_id WHERE "
                    + where.sql()
                    + ")")
            .params(where.params())
            .query(Boolean.class)
            .single();
    if (!found) {
      throw ApiException.notFound();
    }
    return payments.view(id);
  }

  // ------------------------------------------------------------------------------------------
  // Record, verify, reject
  // ------------------------------------------------------------------------------------------

  /** The Accountant records a payment taken at the office: VERIFIED and posted at once. */
  @PreAuthorize("hasAuthority('payments.record')")
  @Transactional
  public ObjectNode record(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    List<FieldError> errors = new ArrayList<>();
    if (!body.isObject()) {
      throw ApiException.validation(
          FieldError.atPointer("", "INVALID_TYPE", "Send a JSON object."));
    }
    body.propertyNames().stream()
        .filter(n ->
            !Set.of("retailerId", "amount", "method", "reference", "paidOn", "note").contains(n))
        .forEach(n ->
            errors.add(
                FieldError.atPointer("/" + n, "UNKNOWN_FIELD", "This field does not exist.")));
    UUID retailer = uuid(body, "retailerId", errors);
    long amount = money(body.get("amount"), "/amount", errors);
    String currency = currency(body.get("amount"));
    JsonNode methodNode = body.get("method");
    String method = methodNode != null && methodNode.isString() ? methodNode.asString() : null;
    if (method == null || !METHODS.contains(method)) {
      errors.add(FieldError.atPointer("/method", "INVALID_VALUE", "Use one of " + METHODS));
    }
    String reference = text(body, "reference", 120, errors);
    String note = text(body, "note", 500, errors);
    LocalDate paidOn = null;
    JsonNode paid = body.get("paidOn");
    if (paid == null || !paid.isString()) {
      errors.add(FieldError.atPointer("/paidOn", "REQUIRED", "Send the date, like 2026-12-16."));
    } else {
      try {
        paidOn = LocalDate.parse(paid.asString());
      } catch (DateTimeParseException e) {
        errors.add(
            FieldError.atPointer("/paidOn", "INVALID_FORMAT", "Use a date like 2026-12-16."));
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    if (amount <= 0) {
      throw new ApiException(ErrorCode.PAYMENT_AMOUNT_INVALID);
    }
    String tenantCurrency = retailerCurrency(Objects.requireNonNull(retailer), caller);
    if (!tenantCurrency.equals(currency)) {
      throw new ApiException(ErrorCode.PAYMENT_AMOUNT_INVALID, "The currency is not the tenant's.");
    }
    UUID id = Ids.newId();
    String paymentNo = documents.paymentNo();
    try {
      jdbc.sql(
              "INSERT INTO core.payments (id, tenant_id, payment_no, retailer_id, method, amount_minor, currency, reference,"
                  + " paid_on, source, status, submitted_by, verified_by, verified_at, created_by, updated_by)"
                  + " VALUES (:id, :t, :no, :retailer, :method, :amount, :currency, :reference, :paidOn, 'ACCOUNTANT',"
                  + " 'PENDING_VERIFICATION', :actor, :actor, now(), :actor, :actor)")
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
    post(id, retailer, amount, paymentNo, paidOn, caller);
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "payment.recorded",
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
        note,
        null);
    return withBalance(payments.view(id), retailer);
  }

  @PreAuthorize("hasAuthority('payments.verify')")
  @Transactional
  public ObjectNode verify(UUID id, JsonNode body, @Nullable String ifMatch) {
    CurrentUser caller = CurrentUsers.require();
    Pending row = lock(id);
    if (ifMatch != null) {
      ETags.requireMatch(ifMatch, row.version());
    }
    requirePending(row);
    List<FieldError> errors = new ArrayList<>();
    if (!body.isObject()) {
      errors.add(FieldError.atPointer("", "INVALID_TYPE", "Send a JSON object."));
    } else {
      body.propertyNames().stream()
          .filter(n -> !Set.of("amount", "note").contains(n))
          .forEach(n ->
              errors.add(
                  FieldError.atPointer("/" + n, "UNKNOWN_FIELD", "This field does not exist.")));
    }
    String note = body.isObject() ? text(body, "note", 500, errors) : null;
    long amount = row.amount();
    JsonNode corrected = body.isObject() ? body.get("amount") : null;
    if (corrected != null && !corrected.isNull()) {
      amount = money(corrected, "/amount", errors);
      if (errors.isEmpty() && !row.currency().equals(currency(corrected))) {
        throw new ApiException(
            ErrorCode.PAYMENT_AMOUNT_INVALID, "The currency is not the payment's.");
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    if (amount <= 0) {
      throw new ApiException(ErrorCode.PAYMENT_AMOUNT_INVALID);
    }
    requireOtherPerson(row, caller);
    jdbc.sql(
            "UPDATE core.payments SET amount_minor = :amount, verified_by = :actor, verified_at = now(), updated_at = now(),"
                + " updated_by = :actor WHERE id = :id")
        .param("amount", amount)
        .param("actor", caller.id())
        .param("id", id)
        .update();
    post(id, row.retailerId(), amount, row.paymentNo(), row.paidOn(), caller);
    Map<String, Object> before =
        Map.of("status", "PENDING_VERIFICATION", "amountMinor", row.amount());
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "payment.verified",
        "payment",
        id,
        before,
        Map.of("status", "VERIFIED", "amountMinor", amount),
        note,
        null);
    return withBalance(payments.view(id), row.retailerId());
  }

  @PreAuthorize("hasAuthority('payments.verify')")
  @Transactional
  public ObjectNode reject(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Pending row = lock(id);
    requirePending(row);
    List<FieldError> errors = new ArrayList<>();
    if (!body.isObject()) {
      errors.add(FieldError.atPointer("", "INVALID_TYPE", "Send a JSON object."));
    } else {
      body.propertyNames().stream()
          .filter(n -> !n.equals("reason"))
          .forEach(n ->
              errors.add(
                  FieldError.atPointer("/" + n, "UNKNOWN_FIELD", "This field does not exist.")));
    }
    String reason = body.isObject() ? text(body, "reason", 500, errors) : null;
    if (body.isObject() && reason == null) {
      errors.add(FieldError.atPointer("/reason", "REQUIRED", "Say why the payment is rejected."));
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    requireOtherPerson(row, caller);
    jdbc.sql(
            "UPDATE core.payments SET status = 'REJECTED', rejection_reason = :reason, verified_by = :actor,"
                + " verified_at = now(), updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("reason", reason)
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "payment.rejected",
        "payment",
        id,
        Map.of("status", "PENDING_VERIFICATION"),
        Map.of("status", "REJECTED"),
        reason,
        null);
    return payments.view(id);
  }

  // ------------------------------------------------------------------------------------------
  // Internals
  // ------------------------------------------------------------------------------------------

  private record Pending(
      UUID id,
      String status,
      UUID retailerId,
      long amount,
      String currency,
      String paymentNo,
      LocalDate paidOn,
      @Nullable UUID collectedBy,
      UUID submittedBy,
      long version) {}

  private Pending lock(UUID id) {
    Where where = scope(CurrentUsers.require()).and("p.id = ?", id);
    return jdbc.sql(
            "SELECT p.id, p.status, p.retailer_id, p.amount_minor, p.currency, p.payment_no, p.paid_on, p.collected_by,"
                + " p.submitted_by, p.version FROM core.payments p JOIN core.retailers r ON r.id = p.retailer_id WHERE "
                + where.sql()
                + " FOR UPDATE OF p")
        .params(where.params())
        .query((rs, n) ->
            new Pending(
                UUID.fromString(rs.getString("id")),
                rs.getString("status"),
                UUID.fromString(rs.getString("retailer_id")),
                rs.getLong("amount_minor"),
                rs.getString("currency").trim(),
                rs.getString("payment_no"),
                rs.getDate("paid_on").toLocalDate(),
                rs.getString("collected_by") == null
                    ? null
                    : UUID.fromString(rs.getString("collected_by")),
                UUID.fromString(rs.getString("submitted_by")),
                rs.getLong("version")))
        .optional()
        .orElseThrow(ApiException::notFound);
  }

  private static void requirePending(Pending row) {
    if (!row.status().equals("PENDING_VERIFICATION")) {
      throw ApiException.withData(
          ErrorCode.PAYMENT_INVALID_TRANSITION, Map.of("currentStatus", row.status()));
    }
  }

  /** Whoever took the money, or submitted the reference, cannot also confirm it. */
  private static void requireOtherPerson(Pending row, CurrentUser caller) {
    UUID origin = row.collectedBy() != null ? row.collectedBy() : row.submittedBy();
    if (origin.equals(caller.id())) {
      throw new ApiException(ErrorCode.PAYMENT_SELF_VERIFICATION);
    }
  }

  /** Posts the PAYMENT entry and links it to the payment, which becomes VERIFIED. */
  private void post(
      UUID id,
      UUID retailer,
      long amount,
      String paymentNo,
      @Nullable LocalDate paidOn,
      CurrentUser caller) {
    UUID entry =
        ledger.post(
            new ReceivableLedger.Entry(
                retailer,
                "PAYMENT",
                -amount,
                paidOn == null ? documents.localDate(clock.instant()) : paidOn,
                paymentNo,
                "PAYMENT",
                id,
                null,
                null),
            AuditWriter.Actor.user(caller.id()));
    jdbc.sql(
            "UPDATE core.payments SET status = 'VERIFIED', receivable_entry_id = :entry, receivable_entry_created_at ="
                + " (SELECT created_at FROM core.receivable_entries WHERE id = :entry), updated_at = now(),"
                + " updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("entry", entry)
        .param("actor", caller.id())
        .param("id", id)
        .update();
  }

  private ObjectNode withBalance(ObjectNode view, UUID retailer) {
    ObjectNode balance = view.putObject("balanceAfter");
    jdbc.sql("SELECT balance_minor, currency FROM core.retailer_balances WHERE retailer_id = :r")
        .param("r", retailer)
        .query((rs, n) -> {
          balance.put("amountMinor", rs.getLong(1));
          balance.put("currency", rs.getString(2).trim());
          return null;
        })
        .list();
    return view;
  }

  private String retailerCurrency(UUID retailer, CurrentUser caller) {
    Where where = new Where().and("r.id = ?", retailer);
    Where routes = DataScopes.ownRoutes(caller, "r.route_id");
    if (routes != null) {
      where.merge(routes);
    }
    return jdbc.sql(
            "SELECT b.currency FROM core.retailers r JOIN core.retailer_balances b ON b.retailer_id = r.id WHERE "
                + where.sql())
        .params(where.params())
        .query((rs, n) -> rs.getString(1).trim())
        .optional()
        .orElseThrow(() ->
            ApiException.validation(
                FieldError.atPointer("/retailerId", "NOT_FOUND", "This retailer does not exist.")));
  }

  /** Sales reps see payments of their retailers; the office sees all. */
  private Where scope(CurrentUser caller) {
    Where where = new Where().and("true");
    if (caller.retailerId() != null) {
      where.and("r.id = ?", caller.retailerId());
    }
    Where routes = DataScopes.ownRoutes(caller, "r.route_id");
    if (routes != null) {
      where.merge(routes);
    }
    return where;
  }

  private static void choice(
      Map<String, String> params, String name, Set<String> allowed, String column, Where where) {
    String raw = params.get(name);
    if (raw != null) {
      if (!allowed.contains(raw)) {
        throw ApiException.validation(FieldError.atParameter(name, "INVALID_VALUE", null));
      }
      where.and(column + " = ?", raw);
    }
  }

  private static void uuid(Map<String, String> params, String name, String column, Where where) {
    String raw = params.get(name);
    if (raw != null) {
      try {
        where.and(column + " = ?", UUID.fromString(raw));
      } catch (IllegalArgumentException e) {
        throw ApiException.validation(FieldError.atParameter(name, "INVALID_FORMAT", null));
      }
    }
  }

  private static @Nullable UUID uuid(JsonNode body, String name, List<FieldError> errors) {
    JsonNode node = body.get(name);
    if (node != null && node.isString()) {
      try {
        return UUID.fromString(node.asString());
      } catch (IllegalArgumentException e) {
        // reported below
      }
    }
    errors.add(FieldError.atPointer("/" + name, "INVALID_FORMAT", "Use an id."));
    return null;
  }

  private static long money(@Nullable JsonNode node, String pointer, List<FieldError> errors) {
    if (node == null || !node.isObject()) {
      errors.add(FieldError.atPointer(pointer, "REQUIRED", "Send {amountMinor, currency}."));
      return 0;
    }
    JsonNode minor = node.get("amountMinor");
    if (minor == null || !minor.isIntegralNumber() || !minor.canConvertToLong()) {
      errors.add(
          FieldError.atPointer(pointer + "/amountMinor", "INVALID_VALUE", "Use a whole number."));
      return 0;
    }
    JsonNode cur = node.get("currency");
    if (cur == null || !cur.isString() || !cur.asString().matches("[A-Z]{3}")) {
      errors.add(
          FieldError.atPointer(pointer + "/currency", "INVALID_VALUE", "Use an ISO 4217 code."));
    }
    return minor.asLong();
  }

  private static String currency(@Nullable JsonNode money) {
    JsonNode cur = money == null ? null : money.get("currency");
    return cur != null && cur.isString() ? cur.asString() : "";
  }

  private static @Nullable String text(
      JsonNode body, String name, int max, List<FieldError> errors) {
    JsonNode node = body.get(name);
    if (node == null || node.isNull() || (node.isString() && node.asString().isBlank())) {
      return null;
    }
    if (!node.isString() || node.asString().length() > max) {
      errors.add(FieldError.atPointer("/" + name, "LENGTH", "Use up to " + max + " characters."));
      return null;
    }
    return node.asString().trim();
  }
}
