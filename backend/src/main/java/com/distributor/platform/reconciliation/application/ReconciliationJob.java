package com.distributor.platform.reconciliation.application;

import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.jobs.TenantJobRunner;
import com.distributor.platform.common.tenant.TenantContext;
import io.micrometer.core.instrument.MeterRegistry;
import java.util.List;
import java.util.UUID;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Nightly check that the cached balances still equal what the ledgers say (BE-4.05; design 5.1,
 * 5.2): stock on hand and reserved against the movement ledger, reserved stock against open orders,
 * and retailer balances against receivable entries. A mismatch opens one RECONCILIATION discrepancy
 * (not a second one while it is still open), logs an alert and counts a metric. The job never
 * corrects a balance: people decide what is right.
 */
@Component
public class ReconciliationJob {

  private static final Logger LOG = LoggerFactory.getLogger(ReconciliationJob.class);
  static final String NAME = "reconciliation";

  private final TenantJobRunner runner;
  private final JdbcClient jdbc;
  private final MeterRegistry meters;

  public ReconciliationJob(TenantJobRunner runner, JdbcClient jdbc, MeterRegistry meters) {
    this.runner = runner;
    this.jdbc = jdbc;
    this.meters = meters;
  }

  @Scheduled(cron = "${app.jobs.reconciliation-cron:0 0 3 * * *}", zone = "UTC")
  @SchedulerLock(name = NAME, lockAtMostFor = "PT1H", lockAtLeastFor = "PT1M")
  public void run() {
    runner.forEachTenant(NAME, tenant -> reconcileTenant());
  }

  /** One tenant's check inside its tenant transaction; returns the number of new discrepancies. */
  public int reconcileTenant() {
    int opened = 0;
    record StockRow(
        UUID warehouse,
        UUID product,
        long onHand,
        long ledgerOnHand,
        long reserved,
        long ledgerReserved) {}
    List<StockRow> stock =
        jdbc.sql("SELECT * FROM core.stock_reconciliation()")
            .query((rs, n) ->
                new StockRow(
                    UUID.fromString(rs.getString("warehouse_id")),
                    UUID.fromString(rs.getString("product_id")),
                    rs.getLong("balance_on_hand"),
                    rs.getLong("ledger_on_hand"),
                    rs.getLong("balance_reserved"),
                    rs.getLong("ledger_reserved")))
            .list();
    for (StockRow row : stock) {
      opened +=
          open(
              "STOCK",
              row.warehouse(),
              row.product(),
              null,
              row.onHand() - row.ledgerOnHand(),
              "STOCK: balance on hand "
                  + row.onHand()
                  + " but ledger "
                  + row.ledgerOnHand()
                  + "; reserved "
                  + row.reserved()
                  + " but ledger "
                  + row.ledgerReserved());
    }
    record ReservationRow(UUID warehouse, UUID product, long balance, long orders) {}
    List<ReservationRow> reservations =
        jdbc.sql("SELECT * FROM core.reservation_reconciliation()")
            .query((rs, n) ->
                new ReservationRow(
                    UUID.fromString(rs.getString("warehouse_id")),
                    UUID.fromString(rs.getString("product_id")),
                    rs.getLong("balance_reserved"),
                    rs.getLong("orders_reserved")))
            .list();
    for (ReservationRow row : reservations) {
      opened +=
          open(
              "RESERVATION",
              row.warehouse(),
              row.product(),
              null,
              row.balance() - row.orders(),
              "RESERVATION: balance reserved "
                  + row.balance()
                  + " but open orders hold "
                  + row.orders());
    }
    record ReceivableRow(UUID retailer, long balance, long ledger) {}
    List<ReceivableRow> receivables =
        jdbc.sql("SELECT * FROM core.receivable_reconciliation()")
            .query((rs, n) ->
                new ReceivableRow(
                    UUID.fromString(rs.getString("retailer_id")),
                    rs.getLong("balance_minor"),
                    rs.getLong("ledger_minor")))
            .list();
    for (ReceivableRow row : receivables) {
      opened +=
          open(
              "RECEIVABLE",
              null,
              null,
              row.retailer(),
              row.balance() - row.ledger(),
              "RECEIVABLE: balance " + row.balance() + " but ledger " + row.ledger());
    }
    return opened;
  }

  private int open(
      String kind,
      @Nullable UUID warehouse,
      @Nullable UUID product,
      @Nullable UUID retailer,
      long difference,
      String reason) {
    meters.counter("reconciliation.mismatches", "kind", kind).increment();
    boolean already =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.discrepancies WHERE discrepancy_type = 'RECONCILIATION'"
                    + " AND status = 'OPEN' AND reason LIKE :prefix AND warehouse_id IS NOT DISTINCT FROM :w"
                    + " AND product_id IS NOT DISTINCT FROM :p AND ref_id IS NOT DISTINCT FROM :r)")
            .param("prefix", kind + ":%")
            .param("w", warehouse)
            .param("p", product)
            .param("r", retailer)
            .query(Boolean.class)
            .single();
    if (already) {
      return 0;
    }
    LOG.error("Reconciliation mismatch for tenant {}: {}", TenantContext.requireTenantId(), reason);
    jdbc.sql(
            "INSERT INTO core.discrepancies (id, tenant_id, discrepancy_type, ref_type, ref_id, warehouse_id,"
                + " product_id, qty_base, reason) VALUES (:id, :t, 'RECONCILIATION', :refType, :refId, :w, :p,"
                + " :qty, :reason)")
        .param("id", Ids.newId())
        .param("t", TenantContext.requireTenantId())
        .param("refType", retailer == null ? null : "RETAILER")
        .param("refId", retailer)
        .param("w", warehouse)
        .param("p", product)
        .param("qty", difference)
        .param("reason", reason)
        .update();
    return 1;
  }
}
