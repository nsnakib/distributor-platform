package com.distributor.platform.portal.application;

import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.receivables.application.PaymentAdminService;
import com.distributor.platform.receivables.application.PaymentService;
import com.distributor.platform.receivables.application.ReceivableQueryService;
import com.distributor.platform.receivables.application.StatementService;
import java.time.Clock;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * The retailer's money pages (BE-8.03): balance, invoices and statement (hidden when the
 * distributor turns them off, D38), their payments, and payment references. All of it is read
 * through the receivables services with the retailer id of the signed-in user, never a client id.
 */
@Service
public class PortalBillingService {

  private static final Set<String> PAGE_PARAMS = Set.of("limit", "cursor");
  private static final Set<String> PAYMENT_PARAMS = Set.of("status", "limit", "cursor");
  private static final Set<String> STATEMENT_PARAMS = Set.of("from", "to");
  private static final int RECENT_ENTRIES = 10;
  private static final int DEFAULT_STATEMENT_DAYS = 30;

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final ReceivableQueryService receivables;
  private final StatementService statements;
  private final PaymentAdminService paymentList;
  private final PaymentService paymentSubmit;
  private final Clock clock;

  public PortalBillingService(
      JdbcClient jdbc,
      JsonMapper json,
      ReceivableQueryService receivables,
      StatementService statements,
      PaymentAdminService paymentList,
      PaymentService paymentSubmit,
      Clock clock) {
    this.jdbc = jdbc;
    this.json = json;
    this.receivables = receivables;
    this.statements = statements;
    this.paymentList = paymentList;
    this.paymentSubmit = paymentSubmit;
    this.clock = clock;
  }

  /** Balance, credit limit, available credit and the latest entries. */
  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_ACCOUNT_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode account() {
    UUID retailerId = Portal.retailerId();
    Portal.requireBalanceVisible(jdbc);
    ObjectNode balance = receivables.balance(retailerId);
    ObjectNode out = json.createObjectNode();
    out.set("balance", balance.get("balance"));
    out.set("creditLimit", balance.get("creditLimit"));
    out.set("availableCredit", balance.get("availableCredit"));
    out.set("lastPaymentAt", balance.get("lastPaymentAt"));
    Page<ObjectNode> entries =
        receivables.entries(
            Map.of("retailerId", retailerId.toString(), "limit", String.valueOf(RECENT_ENTRIES)));
    ArrayNode recent = out.putArray("recentEntries");
    entries.items().forEach(entry -> recent.add(entryView(entry)));
    return out;
  }

  /** Delivery invoices: the INVOICE entries of the ledger, newest first. */
  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_ACCOUNT_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> invoices(Map<String, String> params) {
    UUID retailerId = Portal.retailerId();
    Portal.requireBalanceVisible(jdbc);
    Portal.allowOnly(params, PAGE_PARAMS);
    Map<String, String> query = new LinkedHashMap<>(params);
    query.put("retailerId", retailerId.toString());
    query.put("type", "INVOICE");
    Page<ObjectNode> page = receivables.entries(query);
    Map<UUID, String[]> orders = new HashMap<>();
    UUID[] deliveries =
        page.items().stream()
            .filter(e -> "DELIVERY".equals(e.get("refType").asString()))
            .map(e -> UUID.fromString(e.get("refId").asString()))
            .toArray(UUID[]::new);
    if (deliveries.length > 0) {
      jdbc.sql(
              "SELECT d.id, o.id AS order_id, o.order_no FROM core.deliveries d JOIN core.orders o ON o.id = d.order_id"
                  + " WHERE d.id = ANY (:ids) AND o.retailer_id = :r")
          .param("ids", deliveries)
          .param("r", retailerId)
          .query((rs, n) -> {
            orders.put(
                UUID.fromString(rs.getString("id")),
                new String[] {rs.getString("order_id"), rs.getString("order_no")});
            return null;
          })
          .list();
    }
    List<ObjectNode> items =
        page.items().stream()
            .map(entry -> {
              ObjectNode node = json.createObjectNode();
              node.put("id", entry.get("id").asString());
              node.set("invoiceNo", entry.get("documentNo"));
              node.set("amount", entry.get("amount"));
              node.set("effectiveDate", entry.get("effectiveDate"));
              node.set("postedAt", entry.get("postedAt"));
              JsonNode ref = entry.get("refId");
              String[] order = ref.isNull() ? null : orders.get(UUID.fromString(ref.asString()));
              if (order == null) {
                node.putNull("orderId");
                node.putNull("orderNo");
              } else {
                node.put("orderId", order[0]);
                node.put("orderNo", order[1]);
              }
              return node;
            })
            .toList();
    return new Page<>(items, page.nextCursor());
  }

  /** Statement with a running balance; {from, to} default to the last 30 days. */
  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_ACCOUNT_READ + "')")
  @Transactional(readOnly = true)
  public ObjectNode statement(Map<String, String> params) {
    UUID retailerId = Portal.retailerId();
    Portal.requireBalanceVisible(jdbc);
    Portal.allowOnly(params, STATEMENT_PARAMS);
    LocalDate today = LocalDate.now(clock);
    Map<String, String> query = new LinkedHashMap<>();
    query.put("to", params.getOrDefault("to", today.toString()));
    query.put(
        "from", params.getOrDefault("from", today.minusDays(DEFAULT_STATEMENT_DAYS).toString()));
    return statements.statement(retailerId, query);
  }

  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_ACCOUNT_READ + "')")
  @Transactional(readOnly = true)
  public Page<ObjectNode> payments(Map<String, String> params) {
    Portal.retailerId();
    Portal.allowOnly(params, PAYMENT_PARAMS);
    Page<ObjectNode> page = paymentList.list(params);
    return new Page<>(page.items().stream().map(this::paymentView).toList(), page.nextCursor());
  }

  /** {amount, method, reference, paidOn}: waits as PENDING_VERIFICATION for the Accountant. */
  @PreAuthorize("hasAuthority('" + Permissions.PORTAL_PAYMENTS_SUBMIT + "')")
  @Transactional
  public ObjectNode submitPayment(JsonNode body) {
    Portal.retailerId();
    return paymentView(paymentSubmit.submitPortal(body));
  }

  private ObjectNode paymentView(ObjectNode payment) {
    Portal.remove(
        payment,
        "retailerId",
        "retailerName",
        "collectedBy",
        "collectedByName",
        "tripId",
        "collectedAt");
    return payment;
  }

  private ObjectNode entryView(ObjectNode entry) {
    ObjectNode node = json.createObjectNode();
    node.put("id", entry.get("id").asString());
    node.put("postedAt", entry.get("postedAt").asString());
    node.put("type", entry.get("type").asString());
    node.set("amount", entry.get("amount"));
    node.set("documentNo", entry.get("documentNo"));
    node.set("effectiveDate", entry.get("effectiveDate"));
    node.set("reason", entry.get("reason"));
    return node;
  }
}
