package com.distributor.platform.receivables.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.messaging.Outbox;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.security.Role;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Receivable adjustment requests (BE-7.01; D45, D54): any signed correction to a retailer's balance
 * is requested, then approved by someone else who holds the approving permission. The only
 * exception is a sole Owner approving their own request, which is flagged.
 */
@Service
public class ReceivableAdjustmentService {

  private static final Set<String> LIST_PARAMS = Set.of("status", "retailerId", "limit", "cursor");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;
  private final ReceivableLedger ledger;
  private final Documents documents;
  private final AuditWriter audit;
  private final Outbox outbox;
  private final Clock clock;

  public ReceivableAdjustmentService(
      JdbcClient jdbc,
      JsonMapper json,
      KeysetCursor cursors,
      ReceivableLedger ledger,
      Documents documents,
      AuditWriter audit,
      Outbox outbox,
      Clock clock) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
    this.ledger = ledger;
    this.documents = documents;
    this.audit = audit;
    this.outbox = outbox;
    this.clock = clock;
  }

  @PreAuthorize("hasAuthority('" + Permissions.RECEIVABLES_READ + "')")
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
    Where where = new Where().and("true");
    String status = params.get("status");
    if (status != null) {
      if (!Set.of("PENDING", "APPROVED", "REJECTED").contains(status)) {
        throw ApiException.validation(FieldError.atParameter("status", "INVALID_VALUE", null));
      }
      where.and("a.status = ?", status);
    }
    String retailer = params.get("retailerId");
    if (retailer != null) {
      try {
        where.and("a.retailer_id = ?", UUID.fromString(retailer));
      } catch (IllegalArgumentException e) {
        throw ApiException.validation(FieldError.atParameter("retailerId", "INVALID_FORMAT", null));
      }
    }
    String fingerprint = "radj|" + status + retailer;
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      where.and("a.id < ?", cursors.decode(cursor, fingerprint, 0).id());
    }
    List<UUID> ids =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT a.id FROM core.receivable_adjustment_requests a WHERE "
                        + where.sql()
                        + " ORDER BY a.id DESC LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> UUID.fromString(rs.getString("id")))
                .list());
    String next = null;
    if (ids.size() > limit) {
      ids.subList(limit, ids.size()).clear();
      next = cursors.encode(List.of(), ids.get(ids.size() - 1), fingerprint);
    }
    return new Page<>(ids.stream().map(this::view).toList(), next);
  }

  @PreAuthorize("hasAuthority('receivables.adjust')")
  @Transactional
  public ObjectNode request(JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    List<FieldError> errors = new ArrayList<>();
    if (!body.isObject()) {
      throw ApiException.validation(
          FieldError.atPointer("", "INVALID_TYPE", "Send a JSON object."));
    }
    body.propertyNames().stream()
        .filter(n -> !Set.of("retailerId", "amount", "reason").contains(n))
        .forEach(n ->
            errors.add(
                FieldError.atPointer("/" + n, "UNKNOWN_FIELD", "This field does not exist.")));
    UUID retailer = null;
    JsonNode r = body.get("retailerId");
    try {
      retailer = r != null && r.isString() ? UUID.fromString(r.asString()) : null;
    } catch (IllegalArgumentException e) {
      // reported below
    }
    if (retailer == null) {
      errors.add(FieldError.atPointer("/retailerId", "INVALID_FORMAT", "Use an id."));
    }
    long amount = 0;
    String currency = "";
    JsonNode money = body.get("amount");
    if (money == null || !money.isObject()) {
      errors.add(FieldError.atPointer("/amount", "REQUIRED", "Send {amountMinor, currency}."));
    } else {
      JsonNode minor = money.get("amountMinor");
      if (minor == null
          || !minor.isIntegralNumber()
          || !minor.canConvertToLong()
          || minor.asLong() == 0) {
        errors.add(
            FieldError.atPointer(
                "/amount/amountMinor", "INVALID_VALUE", "Use a whole number, not zero."));
      } else {
        amount = minor.asLong();
      }
      JsonNode cur = money.get("currency");
      currency = cur != null && cur.isString() ? cur.asString() : "";
      if (!currency.matches("[A-Z]{3}")) {
        errors.add(
            FieldError.atPointer("/amount/currency", "INVALID_VALUE", "Use an ISO 4217 code."));
      }
    }
    JsonNode reasonNode = body.get("reason");
    String reason = reasonNode != null && reasonNode.isString() ? reasonNode.asString().trim() : "";
    if (reason.length() < 3 || reason.length() > 500) {
      errors.add(FieldError.atPointer("/reason", "LENGTH", "Use 3 to 500 characters."));
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    String tenantCurrency =
        jdbc.sql("SELECT currency FROM core.retailer_balances WHERE retailer_id = :r")
            .param("r", retailer)
            .query((rs, n) -> rs.getString(1).trim())
            .optional()
            .orElseThrow(() ->
                ApiException.validation(
                    FieldError.atPointer(
                        "/retailerId", "NOT_FOUND", "This retailer does not exist.")));
    if (!tenantCurrency.equals(currency)) {
      throw new ApiException(ErrorCode.CURRENCY_MISMATCH);
    }
    UUID id = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.receivable_adjustment_requests (id, tenant_id, retailer_id, amount_minor, currency, reason,"
                + " requested_by, created_by, updated_by) VALUES (:id, :t, :retailer, :amount, :currency, :reason,"
                + " :actor, :actor, :actor)")
        .param("id", id)
        .param("t", TenantContext.requireTenantId())
        .param("retailer", retailer)
        .param("amount", amount)
        .param("currency", currency)
        .param("reason", reason)
        .param("actor", caller.id())
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "receivable_adjustment.requested",
        "receivable_adjustment",
        id,
        null,
        Map.of("retailerId", Objects.requireNonNull(retailer).toString(), "amountMinor", amount),
        reason,
        null);
    outbox.publish(
        "receivable_adjustment",
        id,
        "receivable_adjustment.requested.v1",
        Map.of(
            "actorId", caller.id().toString(),
            "amountMinor", amount,
            "currency", currency,
            "reason", reason));
    return view(id);
  }

  @PreAuthorize("hasAuthority('receivables.adjust.approve')")
  @Transactional
  public ObjectNode approve(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    Row row = lock(id);
    boolean self = row.requestedBy().equals(caller.id());
    if (self && anotherApprover(caller.id())) {
      throw new ApiException(ErrorCode.RECEIVABLE_ADJUSTMENT_SELF_APPROVAL);
    }
    UUID entry =
        ledger.post(
            new ReceivableLedger.Entry(
                row.retailerId(),
                "ADJUSTMENT",
                row.amount(),
                documents.localDate(clock.instant()),
                null,
                "ADJUSTMENT_REQUEST",
                id,
                row.reason(),
                caller.id()),
            AuditWriter.Actor.user(caller.id()));
    jdbc.sql(
            "UPDATE core.receivable_adjustment_requests SET status = 'APPROVED', approved_by = :actor, decided_at = now(),"
                + " self_approved = :self, receivable_entry_id = :entry, receivable_entry_created_at ="
                + " (SELECT created_at FROM core.receivable_entries WHERE id = :entry), updated_at = now(),"
                + " updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("self", self)
        .param("entry", entry)
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        self ? "receivable_adjustment.approved.self" : "receivable_adjustment.approved",
        "receivable_adjustment",
        id,
        Map.of("status", "PENDING"),
        Map.of("status", "APPROVED", "amountMinor", row.amount()),
        row.reason(),
        null);
    return view(id);
  }

  @PreAuthorize("hasAuthority('receivables.adjust.approve')")
  @Transactional
  public ObjectNode reject(UUID id, JsonNode body) {
    CurrentUser caller = CurrentUsers.require();
    Row row = lock(id);
    List<FieldError> errors = new ArrayList<>();
    JsonNode node = body.isObject() ? body.get("reason") : null;
    String reason = node != null && node.isString() ? node.asString().trim() : "";
    if (!body.isObject()) {
      errors.add(FieldError.atPointer("", "INVALID_TYPE", "Send a JSON object."));
    } else {
      body.propertyNames().stream()
          .filter(n -> !n.equals("reason"))
          .forEach(n ->
              errors.add(
                  FieldError.atPointer("/" + n, "UNKNOWN_FIELD", "This field does not exist.")));
      if (reason.length() < 3 || reason.length() > 500) {
        errors.add(FieldError.atPointer("/reason", "LENGTH", "Say why, in 3 to 500 characters."));
      }
    }
    if (!errors.isEmpty()) {
      throw ApiException.validation(errors.toArray(FieldError[]::new));
    }
    boolean self = row.requestedBy().equals(caller.id());
    if (self && anotherApprover(caller.id())) {
      throw new ApiException(ErrorCode.RECEIVABLE_ADJUSTMENT_SELF_APPROVAL);
    }
    jdbc.sql(
            "UPDATE core.receivable_adjustment_requests SET status = 'REJECTED', approved_by = :actor, decided_at = now(),"
                + " self_approved = :self, updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("self", self)
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "receivable_adjustment.rejected",
        "receivable_adjustment",
        id,
        Map.of("status", "PENDING"),
        Map.of("status", "REJECTED"),
        reason,
        null);
    return view(id);
  }

  private record Row(UUID retailerId, long amount, String reason, UUID requestedBy) {}

  private Row lock(UUID id) {
    record Locked(Row row, String status) {}
    Locked locked =
        jdbc.sql(
                "SELECT retailer_id, amount_minor, reason, requested_by, status FROM core.receivable_adjustment_requests"
                    + " WHERE id = :id FOR UPDATE")
            .param("id", id)
            .query((rs, n) ->
                new Locked(
                    new Row(
                        UUID.fromString(rs.getString("retailer_id")),
                        rs.getLong("amount_minor"),
                        rs.getString("reason"),
                        UUID.fromString(rs.getString("requested_by"))),
                    rs.getString("status")))
            .optional()
            .orElseThrow(ApiException::notFound);
    if (!locked.status().equals("PENDING")) {
      throw ApiException.withData(
          ErrorCode.RECEIVABLE_ADJUSTMENT_INVALID_TRANSITION,
          Map.of("currentStatus", locked.status()));
    }
    return locked.row();
  }

  private boolean anotherApprover(UUID me) {
    String[] roles =
        Arrays.stream(Role.values())
            .filter(r -> Permissions.of(r).contains("receivables.adjust.approve"))
            .map(Role::name)
            .toArray(String[]::new);
    return jdbc.sql(
            "SELECT EXISTS (SELECT 1 FROM core.user_roles r JOIN core.users u ON u.id = r.user_id"
                + " WHERE r.role = ANY (:roles) AND u.status = 'ACTIVE' AND u.id <> :me)")
        .param("roles", roles)
        .param("me", me)
        .query(Boolean.class)
        .single();
  }

  ObjectNode view(UUID id) {
    ObjectNode node = json.createObjectNode();
    boolean found =
        !jdbc.sql(
                "SELECT a.id, a.retailer_id, r.name AS retailer_name, a.amount_minor, a.currency, a.reason, a.status,"
                    + " a.requested_by, ru.display_name AS requested_name, a.approved_by, au.display_name AS approved_name,"
                    + " a.decided_at, a.self_approved, a.receivable_entry_id, a.created_at, a.version"
                    + " FROM core.receivable_adjustment_requests a JOIN core.retailers r ON r.id = a.retailer_id"
                    + " JOIN core.users ru ON ru.id = a.requested_by LEFT JOIN core.users au ON au.id = a.approved_by"
                    + " WHERE a.id = :id")
            .param("id", id)
            .query((rs, n) -> {
              node.put("id", rs.getString("id"));
              node.put("retailerId", rs.getString("retailer_id"));
              node.put("retailerName", rs.getString("retailer_name"));
              ObjectNode amount = node.putObject("amount");
              amount.put("amountMinor", rs.getLong("amount_minor"));
              amount.put("currency", rs.getString("currency").trim());
              node.put("reason", rs.getString("reason"));
              node.put("status", rs.getString("status"));
              ObjectNode by = node.putObject("requestedBy");
              by.put("id", rs.getString("requested_by"));
              by.put("name", rs.getString("requested_name"));
              if (rs.getString("approved_by") == null) {
                node.putNull("decidedBy");
                node.putNull("decidedAt");
              } else {
                ObjectNode decider = node.putObject("decidedBy");
                decider.put("id", rs.getString("approved_by"));
                decider.put("name", rs.getString("approved_name"));
                node.put(
                    "decidedAt",
                    rs.getObject("decided_at", OffsetDateTime.class).toInstant().toString());
              }
              node.put("selfApproved", rs.getBoolean("self_approved"));
              String entry = rs.getString("receivable_entry_id");
              if (entry == null) {
                node.putNull("receivableEntryId");
              } else {
                node.put("receivableEntryId", entry);
              }
              node.put(
                  "createdAt",
                  rs.getObject("created_at", OffsetDateTime.class).toInstant().toString());
              node.put("version", rs.getLong("version"));
              return null;
            })
            .list()
            .isEmpty();
    if (!found) {
      throw ApiException.notFound();
    }
    return node;
  }
}
