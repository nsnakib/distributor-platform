package com.distributor.platform.receivables.application;

import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.DataScopes;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Read side of receivables: running balances and the append-only ledger (API design 6.15). */
@Service
public class ReceivableQueryService {

  private static final Set<String> BALANCE_PARAMS =
      Set.of("routeId", "overLimit", "q", "limit", "cursor");
  private static final Set<String> ENTRY_PARAMS =
      Set.of("retailerId", "type", "postedFrom", "postedTo", "refId", "limit", "cursor");
  private static final Set<String> TYPES =
      Set.of("OPENING_BALANCE", "INVOICE", "PAYMENT", "CREDIT_NOTE", "ADJUSTMENT");
  private static final String OPEN_ORDERS =
      "coalesce((SELECT sum(x.total_minor) FROM core.orders x WHERE x.retailer_id = r.id"
          + " AND x.status IN ('ACCEPTED','PICKING','PACKED','DISPATCHED')), 0)";
  private static final String BALANCE_SELECT =
      "SELECT r.id, r.code, r.name, r.route_id, r.credit_limit_minor, b.balance_minor, b.currency, "
          + OPEN_ORDERS
          + " AS open_minor, (SELECT max(e.created_at) FROM core.receivable_entries e WHERE e.retailer_id = r.id"
          + " AND e.entry_type = 'PAYMENT') AS last_payment_at FROM core.retailers r"
          + " JOIN core.retailer_balances b ON b.retailer_id = r.id";

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;

  public ReceivableQueryService(JdbcClient jdbc, JsonMapper json, KeysetCursor cursors) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
  }

  @PreAuthorize("hasAuthority('" + Permissions.RECEIVABLES_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> balances(Map<String, String> params) {
    check(params, BALANCE_PARAMS);
    int limit = limit(params);
    Where where = new Where().and("true");
    Where scope = DataScopes.ownRoutes(CurrentUsers.require(), "r.route_id");
    if (scope != null) {
      where.merge(scope);
    }
    uuid(params, "routeId", "r.route_id", where);
    if ("true".equals(params.get("overLimit"))) {
      where.and(
          "r.credit_limit_minor IS NOT NULL AND b.balance_minor + "
              + OPEN_ORDERS
              + " > r.credit_limit_minor");
    }
    String q = params.get("q");
    if (q != null && !q.isBlank()) {
      String ph =
          where.param(
              "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
      where.and("(r.code ILIKE " + ph + " OR r.name ILIKE " + ph + ")");
    }
    String fingerprint = "balances|" + params.get("routeId") + params.get("overLimit") + q;
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      where.and("r.id > " + where.param(cursors.decode(cursor, fingerprint, 0).id()));
    }
    List<ObjectNode> rows =
        new ArrayList<>(
            jdbc.sql(
                    BALANCE_SELECT
                        + " WHERE "
                        + where.sql()
                        + " ORDER BY r.id LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> balance(rs))
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      next =
          cursors.encode(
              List.of(),
              UUID.fromString(rows.get(rows.size() - 1).get("retailerId").asString()),
              fingerprint);
    }
    return new Page<>(rows, next);
  }

  @PreAuthorize(
      "hasAnyAuthority('"
          + Permissions.RECEIVABLES_READ
          + "','"
          + Permissions.PORTAL_ACCOUNT_READ
          + "')")
  @Transactional(readOnly = true)
  public ObjectNode balance(UUID retailerId) {
    Where where = new Where().and("r.id = ?", retailerId);
    ownRetailerOnly(where, "r.id");
    Where scope = DataScopes.ownRoutes(CurrentUsers.require(), "r.route_id");
    if (scope != null) {
      where.merge(scope);
    }
    return jdbc.sql(BALANCE_SELECT + " WHERE " + where.sql())
        .params(where.params())
        .query((rs, n) -> balance(rs))
        .optional()
        .orElseThrow(ApiException::notFound);
  }

  @PreAuthorize(
      "hasAnyAuthority('"
          + Permissions.RECEIVABLES_READ
          + "','"
          + Permissions.PORTAL_ACCOUNT_READ
          + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> entries(Map<String, String> params) {
    check(params, ENTRY_PARAMS);
    int limit = limit(params);
    Where where = new Where().and("true");
    ownRetailerOnly(where, "e.retailer_id");
    Where scope = DataScopes.ownRoutes(CurrentUsers.require(), "r.route_id");
    if (scope != null) {
      where.merge(scope);
    }
    uuid(params, "retailerId", "e.retailer_id", where);
    uuid(params, "refId", "e.ref_id", where);
    String type = params.get("type");
    if (type != null) {
      if (!TYPES.contains(type)) {
        throw ApiException.validation(FieldError.atParameter("type", "INVALID_VALUE", null));
      }
      where.and("e.entry_type = ?", type);
    }
    instant(params, "postedFrom", "e.created_at >= ?", where);
    instant(params, "postedTo", "e.created_at < ?", where);
    String fingerprint =
        "entries|"
            + params.entrySet().stream()
                .filter(e -> !e.getKey().equals("cursor") && !e.getKey().equals("limit"))
                .sorted(Map.Entry.comparingByKey())
                .toList();
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position at = cursors.decode(cursor, fingerprint, 1);
      String ts = where.param(Timestamp.from(Instant.parse(at.keys().get(0))));
      String id = where.param(at.id());
      where.and("(e.created_at, e.id) < (" + ts + ", " + id + ")");
    }
    List<ObjectNode> rows =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT e.id, e.created_at, e.retailer_id, e.entry_type, e.amount_minor, e.currency, e.document_no,"
                        + " e.ref_type, e.ref_id, e.effective_date, e.reason, e.actor_type, e.actor_id, e.actor_label,"
                        + " e.approved_by FROM core.receivable_entries e JOIN core.retailers r ON r.id = e.retailer_id"
                        + " WHERE "
                        + where.sql()
                        + " ORDER BY e.created_at DESC, e.id DESC LIMIT "
                        + (limit + 1))
                .params(where.params())
                .query((rs, n) -> entry(rs))
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      ObjectNode last = rows.get(rows.size() - 1);
      next =
          cursors.encode(
              List.of(last.get("postedAt").asString()),
              UUID.fromString(last.get("id").asString()),
              fingerprint);
    }
    return new Page<>(rows, next);
  }

  /** A retailer user sees only their own retailer's figures. */
  private static void ownRetailerOnly(Where where, String column) {
    UUID own = CurrentUsers.require().retailerId();
    if (own != null) {
      where.and(column + " = ?", own);
    }
  }

  private ObjectNode balance(ResultSet rs) throws SQLException {
    String currency = rs.getString("currency").trim();
    long balance = rs.getLong("balance_minor");
    long open = rs.getLong("open_minor");
    ObjectNode node = json.createObjectNode();
    node.put("retailerId", rs.getString("id"));
    node.put("retailerCode", rs.getString("code"));
    node.put("retailerName", rs.getString("name"));
    node.put("routeId", rs.getString("route_id"));
    node.set("balance", money(balance, currency));
    node.set("openOrdersValue", money(open, currency));
    long limit = rs.getLong("credit_limit_minor");
    if (rs.wasNull()) {
      node.putNull("creditLimit");
      node.putNull("availableCredit");
    } else {
      node.set("creditLimit", money(limit, currency));
      node.set("availableCredit", money(limit - balance - open, currency));
    }
    OffsetDateTime payment = rs.getObject("last_payment_at", OffsetDateTime.class);
    if (payment == null) {
      node.putNull("lastPaymentAt");
    } else {
      node.put("lastPaymentAt", payment.toInstant().toString());
    }
    return node;
  }

  private ObjectNode entry(ResultSet rs) throws SQLException {
    ObjectNode node = json.createObjectNode();
    String currency = rs.getString("currency").trim();
    node.put("id", rs.getString("id"));
    node.put("postedAt", rs.getObject("created_at", OffsetDateTime.class).toInstant().toString());
    node.put("retailerId", rs.getString("retailer_id"));
    node.put("type", rs.getString("entry_type"));
    node.set("amount", money(rs.getLong("amount_minor"), currency));
    nullable(node, "documentNo", rs.getString("document_no"));
    nullable(node, "refType", rs.getString("ref_type"));
    nullable(node, "refId", rs.getString("ref_id"));
    node.put("effectiveDate", rs.getDate("effective_date").toLocalDate().toString());
    nullable(node, "reason", rs.getString("reason"));
    node.put("actorType", rs.getString("actor_type"));
    nullable(node, "actorId", rs.getString("actor_id"));
    nullable(node, "actorLabel", rs.getString("actor_label"));
    nullable(node, "approvedBy", rs.getString("approved_by"));
    return node;
  }

  private ObjectNode money(long amountMinor, String currency) {
    ObjectNode node = json.createObjectNode();
    node.put("amountMinor", amountMinor);
    node.put("currency", currency);
    return node;
  }

  private static void nullable(ObjectNode node, String name, @Nullable String value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value);
    }
  }

  private static void check(Map<String, String> params, Set<String> allowed) {
    params.keySet().stream()
        .filter(n -> !allowed.contains(n))
        .findFirst()
        .ifPresent(n -> {
          throw ApiException.validation(
              FieldError.atParameter(n, "UNKNOWN_FIELD", "This filter does not exist."));
        });
  }

  private static int limit(Map<String, String> params) {
    try {
      return Limits.pageSize(
          params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
  }

  private static void uuid(Map<String, String> params, String name, String column, Where where) {
    String value = params.get(name);
    if (value == null) {
      return;
    }
    try {
      where.and(column + " = ?", UUID.fromString(value));
    } catch (IllegalArgumentException e) {
      throw ApiException.validation(FieldError.atParameter(name, "INVALID_FORMAT", "Use a UUID."));
    }
  }

  private static void instant(Map<String, String> params, String name, String clause, Where where) {
    String value = params.get(name);
    if (value == null) {
      return;
    }
    try {
      where.and(clause, Timestamp.from(Instant.parse(value)));
    } catch (DateTimeParseException e) {
      throw ApiException.validation(
          FieldError.atParameter(
              name, "INVALID_FORMAT", "Use a UTC time like 2026-12-31T00:00:00Z."));
    }
  }
}
