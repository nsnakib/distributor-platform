package com.distributor.platform.receivables.application;

import com.distributor.platform.common.tenant.TenantContext;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Numbers for financial documents (invoice, credit note, return, payment) and the tenant-local date
 * of an event. Numbers come from the per-tenant counters, so they are gap-free per rolled-back
 * transaction and unique per tenant.
 */
@Component
public class Documents {

  private final JdbcClient jdbc;

  public Documents(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Invoice number such as DI-000310; the prefix is a tenant setting. */
  @Transactional(propagation = Propagation.MANDATORY)
  public String invoiceNo() {
    return number("DELIVERY_INVOICE", "invoice_no_prefix");
  }

  /** Credit note number such as CN-000012. */
  @Transactional(propagation = Propagation.MANDATORY)
  public String creditNoteNo() {
    return number("CREDIT_NOTE", "credit_note_no_prefix");
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public String returnNo() {
    return String.format("RT-%06d", next("RETURN"));
  }

  @Transactional(propagation = Propagation.MANDATORY)
  public String paymentNo() {
    return String.format("PAY-%06d", next("PAYMENT"));
  }

  /** The calendar date of the instant in the tenant's time zone. */
  @Transactional(propagation = Propagation.MANDATORY)
  public LocalDate localDate(Instant at) {
    return jdbc.sql(
            "SELECT (CAST(:at AS timestamptz) AT TIME ZONE t.time_zone)::date FROM core.tenants t"
                + " WHERE t.id = :tenant")
        .param("at", Timestamp.from(at))
        .param("tenant", TenantContext.requireTenantId())
        .query((rs, n) -> rs.getDate(1).toLocalDate())
        .single();
  }

  private String number(String counter, String prefixColumn) {
    String prefix =
        jdbc.sql("SELECT " + prefixColumn + " FROM core.tenant_settings")
            .query((rs, n) -> rs.getString(1))
            .single();
    return prefix + "-" + String.format("%06d", next(counter));
  }

  private long next(String counter) {
    return jdbc.sql("SELECT core.next_document_number(:type, '')")
        .param("type", counter)
        .query(Long.class)
        .single();
  }
}
