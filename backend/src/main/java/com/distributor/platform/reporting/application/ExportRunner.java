package com.distributor.platform.reporting.application;

import com.distributor.platform.common.crud.Where;
import com.distributor.platform.common.messaging.Outbox;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.DataScopes;
import com.distributor.platform.common.storage.FileStore;
import com.distributor.platform.common.tenant.TenantContext;
import jakarta.annotation.PreDestroy;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Builds CSV exports in the background (BE-7.01; D55), one tenant context per job. The file is
 * built in memory (capped) and stored through the file store; the job row says how it went.
 */
@Component
public class ExportRunner {

  static final int MAX_ROWS = 200_000;
  static final int EXPIRY_DAYS = 7;
  private static final Logger LOG = LoggerFactory.getLogger(ExportRunner.class);

  private final ExecutorService executor =
      Executors.newFixedThreadPool(
          2,
          r -> {
            Thread thread = new Thread(r, "export-runner");
            thread.setDaemon(true);
            return thread;
          });
  private final JdbcClient jdbc;
  private final FileStore files;
  private final TransactionTemplate transaction;
  private final Outbox outbox;

  public ExportRunner(
      JdbcClient jdbc, FileStore files, PlatformTransactionManager manager, Outbox outbox) {
    this.outbox = outbox;
    this.jdbc = jdbc;
    this.files = files;
    this.transaction = new TransactionTemplate(manager);
  }

  @PreDestroy
  void stop() {
    // Graceful shutdown: let running exports finish (bounded), then give up. A job that is cut off
    // stays RUNNING; the owner sees it never completes and requests it again.
    executor.shutdown();
    try {
      if (!executor.awaitTermination(20, java.util.concurrent.TimeUnit.SECONDS)) {
        executor.shutdownNow();
      }
    } catch (InterruptedException e) {
      executor.shutdownNow();
      Thread.currentThread().interrupt();
    }
  }

  void submit(UUID jobId, String type, TenantContext.Values context, CurrentUser caller) {
    executor.execute(() ->
        TenantContext.callAs(
            context,
            () -> {
              try {
                run(jobId, type, caller);
              } catch (RuntimeException e) {
                LOG.error("Export job {} failed", jobId, e);
                fail(jobId, "The export could not be built. Try again.");
              }
              return null;
            }));
  }

  private void run(UUID jobId, String type, CurrentUser caller) {
    transaction.executeWithoutResult(status ->
        jdbc.sql(
                "UPDATE core.export_jobs SET status = 'RUNNING', started_at = now(), updated_at = now(),"
                    + " version = version + 1 WHERE id = :id AND status = 'QUEUED'")
            .param("id", jobId)
            .update());
    List<List<String>> table = build(type, caller);
    StringBuilder csv = new StringBuilder();
    for (List<String> row : table) {
      csv.append(line(row));
    }
    byte[] bytes = csv.toString().getBytes(StandardCharsets.UTF_8);
    UUID tenant = TenantContext.requireTenantId();
    String key =
        "exports/" + tenant + "/" + jobId + "/" + type.toLowerCase(java.util.Locale.ROOT) + ".csv";
    files.put(key, bytes);
    transaction.executeWithoutResult(status ->
        jdbc.sql(
                "UPDATE core.export_jobs SET status = 'COMPLETED', file_key = :key, file_size_bytes = :size,"
                    + " row_count = :rows, finished_at = now(), expires_at = now() + make_interval(days => :days),"
                    + " updated_at = now(), version = version + 1 WHERE id = :id")
            .param("key", key)
            .param("size", (long) bytes.length)
            .param("rows", (long) table.size() - 1)
            .param("days", EXPIRY_DAYS)
            .param("id", jobId)
            .update());
    transaction.executeWithoutResult(status ->
        outbox.publish(
            "export_job",
            jobId,
            "export.completed.v1",
            java.util.Map.of("userId", caller.id().toString(), "exportType", type)));
  }

  private void fail(UUID jobId, String message) {
    try {
      transaction.executeWithoutResult(status ->
          jdbc.sql(
                  "UPDATE core.export_jobs SET status = 'FAILED', error_message = :message, finished_at = now(),"
                      + " updated_at = now(), version = version + 1 WHERE id = :id AND status IN ('QUEUED','RUNNING')")
              .param("message", message)
              .param("id", jobId)
              .update());
    } catch (RuntimeException e) {
      LOG.error("Could not mark export job {} failed", jobId, e);
    }
  }

  private List<List<String>> build(String type, CurrentUser caller) {
    List<List<String>> table = new ArrayList<>();
    switch (type) {
      case "ORDERS" -> {
        table.add(
            List.of(
                "orderNo",
                "status",
                "retailer",
                "warehouse",
                "route",
                "createdAt",
                "currency",
                "totalMinor"));
        Where where = new Where().and("o.order_no IS NOT NULL");
        Where scope = DataScopes.ownRoutes(caller, "o.route_id");
        if (scope != null) {
          where.merge(scope);
        }
        read(
            "SELECT o.order_no, o.status, r.name AS retailer, w.name AS warehouse, ro.name AS route, o.created_at,"
                + " o.currency, o.total_minor FROM core.orders o JOIN core.retailers r ON r.id = o.retailer_id"
                + " JOIN core.warehouses w ON w.id = o.warehouse_id JOIN core.routes ro ON ro.id = o.route_id WHERE "
                + where.sql()
                + " ORDER BY o.created_at, o.id LIMIT "
                + (MAX_ROWS + 1),
            where,
            table,
            8);
      }
      case "STOCK" -> {
        table.add(List.of("warehouse", "sku", "product", "onHand", "reserved", "available"));
        read(
            "SELECT w.name, p.sku, p.name, b.on_hand, b.reserved, b.available FROM core.stock_balances b"
                + " JOIN core.warehouses w ON w.id = b.warehouse_id JOIN core.products p ON p.id = b.product_id"
                + " ORDER BY w.name, p.sku LIMIT "
                + (MAX_ROWS + 1),
            new Where(),
            table,
            6);
      }
      case "RECEIVABLES" -> {
        table.add(List.of("retailer", "route", "currency", "balanceMinor", "creditLimitMinor"));
        Where where = new Where().and("true");
        Where scope = DataScopes.ownRoutes(caller, "r.route_id");
        if (scope != null) {
          where.merge(scope);
        }
        read(
            "SELECT r.name, ro.name, b.currency, b.balance_minor, r.credit_limit_minor FROM core.retailer_balances b"
                + " JOIN core.retailers r ON r.id = b.retailer_id JOIN core.routes ro ON ro.id = r.route_id WHERE "
                + where.sql()
                + " ORDER BY r.name, r.id LIMIT "
                + (MAX_ROWS + 1),
            where,
            table,
            5);
      }
      default -> throw new IllegalArgumentException("Unsupported export type " + type);
    }
    if (table.size() > MAX_ROWS + 1) {
      throw new IllegalStateException("Export too large");
    }
    return table;
  }

  private void read(String sql, Where where, List<List<String>> table, int columns) {
    transaction.executeWithoutResult(status -> {
      // Exports are background work: raise the 5 s interactive limit for this transaction only.
      jdbc.sql("SET LOCAL statement_timeout = '60s'").update();
      jdbc.sql(sql)
          .params(where.params())
          .query((rs, n) -> {
            List<String> row = new ArrayList<>(columns);
            for (int i = 1; i <= columns; i++) {
              Object value = rs.getObject(i);
              row.add(
                  value == null
                      ? ""
                      : value instanceof OffsetDateTime at
                          ? at.toInstant().toString()
                          : value.toString().trim());
            }
            table.add(row);
            return null;
          })
          .list();
    });
  }

  /** One CSV line; fields that start with a formula character are neutralised (CSV injection). */
  static String line(List<String> fields) {
    StringBuilder out = new StringBuilder();
    for (int i = 0; i < fields.size(); i++) {
      if (i > 0) {
        out.append(',');
      }
      String value = fields.get(i);
      if (!value.isEmpty() && "=+-@\t\r".indexOf(value.charAt(0)) >= 0 && !isNumber(value)) {
        value = "'" + value;
      }
      if (value.contains(",")
          || value.contains("\"")
          || value.contains("\n")
          || value.contains("\r")) {
        value = "\"" + value.replace("\"", "\"\"") + "\"";
      }
      out.append(value);
    }
    return out.append("\r\n").toString();
  }

  private static boolean isNumber(String value) {
    return value.matches("-?[0-9]+(\\.[0-9]+)?");
  }
}
