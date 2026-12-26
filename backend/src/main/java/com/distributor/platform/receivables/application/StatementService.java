package com.distributor.platform.receivables.application;

import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.DataScopes;
import com.distributor.platform.common.security.Permissions;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** Retailer statement with a running balance (BE-7.02; D33): opening, entries, closing. */
@Service
public class StatementService {

  private final JdbcClient jdbc;
  private final JsonMapper json;

  public StatementService(JdbcClient jdbc, JsonMapper json) {
    this.jdbc = jdbc;
    this.json = json;
  }

  @PreAuthorize(
      "hasAnyAuthority('"
          + Permissions.RECEIVABLES_READ
          + "','"
          + Permissions.PORTAL_ACCOUNT_READ
          + "')")
  @Transactional(readOnly = true)
  public ObjectNode statement(UUID retailerId, Map<String, String> params) {
    Where where = new Where().and("r.id = ?", retailerId);
    UUID own = CurrentUsers.require().retailerId();
    if (own != null && !own.equals(retailerId)) {
      throw ApiException.notFound();
    }
    Where scope = DataScopes.ownRoutes(CurrentUsers.require(), "r.route_id");
    if (scope != null) {
      where.merge(scope);
    }
    String retailerName =
        jdbc.sql("SELECT r.name FROM core.retailers r WHERE " + where.sql())
            .params(where.params())
            .query((rs, n) -> rs.getString(1))
            .optional()
            .orElseThrow(ApiException::notFound);
    for (String param : params.keySet()) {
      if (!param.equals("from") && !param.equals("to")) {
        throw ApiException.validation(
            FieldError.atParameter(param, "UNKNOWN_FIELD", "This filter does not exist."));
      }
    }
    LocalDate from = date(params, "from");
    LocalDate to = date(params, "to");
    if (to.isBefore(from)) {
      throw ApiException.validation(
          FieldError.atParameter("to", "INVALID_VALUE", "The end date is before the start date."));
    }
    ObjectNode node = json.createObjectNode();
    node.put("retailerId", retailerId.toString());
    node.put("retailerName", retailerName);
    node.put("from", from.toString());
    node.put("to", to.toString());
    ArrayNode entries = node.putArray("entries");
    long[] closing = {0};
    String[] currency = {""};
    jdbc.sql(
            "SELECT * FROM core.retailer_statement(:r, :from, :to) ORDER BY effective_date, created_at NULLS FIRST, entry_id")
        .param("r", retailerId)
        .param("from", java.sql.Date.valueOf(from))
        .param("to", java.sql.Date.valueOf(to))
        .query((rs, n) -> {
          currency[0] = rs.getString("currency").trim();
          closing[0] = rs.getLong("running_balance_minor");
          if (rs.getString("entry_type").equals("OPENING")) {
            ObjectNode opening = node.putObject("opening");
            opening.put("amountMinor", rs.getLong("running_balance_minor"));
            opening.put("currency", currency[0]);
            return null;
          }
          ObjectNode entry = entries.addObject();
          entry.put("entryId", rs.getString("entry_id"));
          entry.put("effectiveDate", rs.getString("effective_date"));
          entry.put(
              "createdAt", rs.getObject("created_at", OffsetDateTime.class).toInstant().toString());
          entry.put("type", rs.getString("entry_type"));
          text(entry, "documentNo", rs.getString("document_no"));
          text(entry, "reason", rs.getString("reason"));
          ObjectNode amount = entry.putObject("amount");
          amount.put("amountMinor", rs.getLong("amount_minor"));
          amount.put("currency", currency[0]);
          ObjectNode running = entry.putObject("runningBalance");
          running.put("amountMinor", rs.getLong("running_balance_minor"));
          running.put("currency", currency[0]);
          return null;
        })
        .list();
    ObjectNode close = node.putObject("closing");
    close.put("amountMinor", closing[0]);
    close.put("currency", currency[0]);
    return node;
  }

  private static void text(ObjectNode node, String name, String value) {
    if (value == null) {
      node.putNull(name);
    } else {
      node.put(name, value);
    }
  }

  private static LocalDate date(Map<String, String> params, String name) {
    String raw = params.get(name);
    if (raw == null) {
      throw ApiException.validation(FieldError.atParameter(name, "REQUIRED", "Send a date."));
    }
    try {
      return LocalDate.parse(raw);
    } catch (DateTimeParseException e) {
      throw ApiException.validation(
          FieldError.atParameter(name, "INVALID_FORMAT", "Use a date like 2026-12-01."));
    }
  }
}
