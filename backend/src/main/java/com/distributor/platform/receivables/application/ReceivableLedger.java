package com.distributor.platform.receivables.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.tenant.TenantContext;
import java.time.LocalDate;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * The only writer of receivables. An entry is appended and the retailer's running balance moves by
 * the same amount in the caller's transaction (design P3); the balance update comes first because
 * it takes the row lock that serialises postings and credit checks for one retailer.
 */
@Service
public class ReceivableLedger {

  /** One ledger posting. Amount is signed: positive increases what the retailer owes. */
  public record Entry(
      UUID retailerId,
      String type,
      long amountMinor,
      LocalDate effectiveDate,
      @Nullable String documentNo,
      @Nullable String refType,
      @Nullable UUID refId,
      @Nullable String reason,
      @Nullable UUID approvedBy) {}

  private final JdbcClient jdbc;

  public ReceivableLedger(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Appends the entry and returns its id. */
  @Transactional(propagation = Propagation.MANDATORY)
  public UUID post(Entry entry, AuditWriter.Actor actor) {
    String currency =
        jdbc.sql(
                "UPDATE core.retailer_balances SET balance_minor = balance_minor + :amount, last_entry_at = now(),"
                    + " updated_at = now(), version = version + 1 WHERE retailer_id = :retailer RETURNING currency")
            .param("amount", entry.amountMinor())
            .param("retailer", entry.retailerId())
            .query(String.class)
            .optional()
            .orElseThrow(() -> new IllegalStateException("retailer has no balance row"));
    UUID id = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.receivable_entries (id, tenant_id, retailer_id, entry_type, amount_minor, currency,"
                + " document_no, ref_type, ref_id, effective_date, reason, actor_type, actor_id, actor_label,"
                + " approved_by) VALUES (:id, :tenant, :retailer, :type, :amount, :currency, :doc, :refType, :refId,"
                + " :date, :reason, :actorType, :actorId, :actorLabel, :approvedBy)")
        .param("id", id)
        .param("tenant", TenantContext.requireTenantId())
        .param("retailer", entry.retailerId())
        .param("type", entry.type())
        .param("amount", entry.amountMinor())
        .param("currency", currency.trim())
        .param("doc", entry.documentNo())
        .param("refType", entry.refType())
        .param("refId", entry.refId())
        .param("date", java.sql.Date.valueOf(entry.effectiveDate()))
        .param("reason", entry.reason())
        .param("actorType", actor.type())
        .param("actorId", actor.id())
        .param("actorLabel", actor.label())
        .param("approvedBy", entry.approvedBy())
        .update();
    return id;
  }

  /** True when the retailer already has an opening balance entry. */
  @Transactional(propagation = Propagation.MANDATORY)
  public boolean hasOpeningBalance(UUID retailerId) {
    return jdbc.sql(
            "SELECT EXISTS (SELECT 1 FROM core.receivable_entries WHERE retailer_id = :r AND entry_type = 'OPENING_BALANCE')")
        .param("r", retailerId)
        .query(Boolean.class)
        .single();
  }
}
