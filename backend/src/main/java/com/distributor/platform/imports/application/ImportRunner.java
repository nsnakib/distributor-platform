package com.distributor.platform.imports.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.storage.FileStore;
import com.distributor.platform.common.tenant.TenantContext;
import jakarta.annotation.PreDestroy;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.sql.DataSource;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceUtils;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Runs import jobs in the background, one tenant context per job. All rows are tried inside one
 * transaction, each behind a savepoint; any error rolls everything back and the job FAILS with an
 * error report, otherwise the whole file is committed together (all-or-nothing).
 */
@Component
public class ImportRunner {

  static final int MAX_ROWS = 5000;
  private static final int MAX_REPORTED_ERRORS = 1000;
  private static final Logger LOG = LoggerFactory.getLogger(ImportRunner.class);

  private record Failure(int row, String column, String code, String message) {}

  private final ExecutorService executor =
      Executors.newFixedThreadPool(
          2,
          r -> {
            Thread thread = new Thread(r, "import-runner");
            thread.setDaemon(true);
            return thread;
          });
  private final JdbcClient jdbc;
  private final FileStore files;
  private final ImportRows rows;
  private final AuditWriter audit;
  private final TransactionTemplate transaction;
  private final DataSource dataSource;

  public ImportRunner(
      JdbcClient jdbc,
      FileStore files,
      ImportRows rows,
      AuditWriter audit,
      PlatformTransactionManager manager,
      DataSource dataSource) {
    this.jdbc = jdbc;
    this.files = files;
    this.rows = rows;
    this.audit = audit;
    this.transaction = new TransactionTemplate(manager);
    this.dataSource = dataSource;
  }

  @PreDestroy
  void stop() {
    executor.shutdown();
  }

  /** Queues the job; the context and caller are copied because the request thread moves on. */
  void submit(UUID jobId, ImportType type, TenantContext.Values context, CurrentUser caller) {
    executor.execute(() -> {
      try {
        TenantContext.callAs(
            context,
            () -> {
              run(jobId, type, caller);
              return null;
            });
      } catch (RuntimeException e) {
        LOG.error("Import job {} crashed", jobId, e);
        TenantContext.callAs(
            context,
            () -> {
              crashed(jobId);
              return null;
            });
      }
    });
  }

  private void crashed(UUID jobId) {
    try {
      transaction.executeWithoutResult(status ->
          jdbc.sql(
                  "UPDATE core.import_jobs SET status = 'FAILED', error_rows = 0, finished_at = now(),"
                      + " updated_at = now(), version = version + 1 WHERE id = :id AND status IN ('QUEUED','VALIDATING')")
              .param("id", jobId)
              .update());
    } catch (RuntimeException e) {
      LOG.error("Could not mark import job {} failed", jobId, e);
    }
  }

  private void run(UUID jobId, ImportType type, CurrentUser caller) {
    Integer started =
        transaction.execute(status ->
            jdbc.sql(
                    "UPDATE core.import_jobs SET status = 'VALIDATING', started_at = now(), updated_at = now(),"
                        + " version = version + 1 WHERE id = :id AND status = 'QUEUED'")
                .param("id", jobId)
                .update());
    if (started == null || started == 0) {
      return;
    }
    record Source(String fileKey, @Nullable UUID warehouseId) {}
    Source source =
        transaction.execute(status ->
            jdbc.sql("SELECT file_key, warehouse_id FROM core.import_jobs WHERE id = :id")
                .param("id", jobId)
                .query((rs, n) ->
                    new Source(
                        rs.getString(1),
                        rs.getString(2) == null ? null : UUID.fromString(rs.getString(2))))
                .single());
    if (source == null) {
      return;
    }
    String fileKey = source.fileKey();
    UUID warehouseId = source.warehouseId();
    List<Failure> failures = new ArrayList<>();
    List<Map<String, String>> data = readFile(files.get(fileKey), type, failures);
    int total = data.size();
    int[] counts = {0};
    if (failures.isEmpty()) {
      Boolean committed =
          transaction.execute(status -> {
            // Background work may exceed the interactive 5 s limit of the app role (connection
            // budget runbook); this transaction only.
            jdbc.sql("SET LOCAL statement_timeout = '60s'").update();
            Set<UUID> touchedLists = new HashSet<>();
            int line = 1;
            for (Map<String, String> cells : data) {
              line++;
              try {
                applyBehindSavepoint(type, cells, caller, touchedLists, jobId, warehouseId);
                counts[0]++;
              } catch (ApiException e) {
                collect(line, e, failures);
              }
            }
            if (!failures.isEmpty()) {
              status.setRollbackOnly();
              return false;
            }
            String now =
                jdbc.sql("SELECT status FROM core.import_jobs WHERE id = :id FOR UPDATE")
                    .param("id", jobId)
                    .query(String.class)
                    .single();
            if (!now.equals("VALIDATING")) {
              status.setRollbackOnly();
              return false;
            }
            for (UUID list : touchedLists) {
              jdbc.sql(
                      "UPDATE core.price_lists SET updated_at = now(), updated_by = :actor, version = version + 1 WHERE id = :id")
                  .param("actor", caller.id())
                  .param("id", list)
                  .update();
            }
            jdbc.sql(
                    "UPDATE core.import_jobs SET status = 'COMPLETED', total_rows = :n, valid_rows = :n, error_rows = 0,"
                        + " finished_at = now(), updated_at = now(), version = version + 1 WHERE id = :id")
                .param("n", total)
                .param("id", jobId)
                .update();
            audit.record(
                AuditWriter.Actor.user(caller.id()),
                "import.completed",
                "import_job",
                jobId,
                null,
                Map.of("type", type.name(), "rows", total),
                null,
                null);
            return true;
          });
      if (Boolean.TRUE.equals(committed) || failures.isEmpty()) {
        return; // completed, or cancelled while running
      }
    }
    fail(jobId, total, failures);
  }

  /**
   * One row behind a JDBC savepoint: a failed statement (such as a duplicate key) aborts the
   * PostgreSQL transaction, so the row is rolled back to the savepoint and the job carries on.
   */
  private void applyBehindSavepoint(
      ImportType type,
      Map<String, String> cells,
      CurrentUser caller,
      Set<UUID> touchedLists,
      UUID jobId,
      @Nullable UUID warehouseId) {
    Connection connection = DataSourceUtils.getConnection(dataSource);
    try {
      Savepoint savepoint = connection.setSavepoint();
      try {
        rows.apply(type, cells, caller, touchedLists, jobId, warehouseId);
        connection.releaseSavepoint(savepoint);
      } catch (RuntimeException e) {
        connection.rollback(savepoint);
        throw e;
      }
    } catch (SQLException e) {
      throw new IllegalStateException(e);
    } finally {
      DataSourceUtils.releaseConnection(connection, dataSource);
    }
  }

  private void fail(UUID jobId, int total, List<Failure> failures) {
    int failedRows = (int) failures.stream().map(Failure::row).distinct().count();
    StringBuilder report = new StringBuilder(Csv.line(List.of("row", "column", "code", "message")));
    failures.stream()
        .limit(MAX_REPORTED_ERRORS)
        .forEach(f ->
            report.append(
                Csv.line(List.of(String.valueOf(f.row()), f.column(), f.code(), f.message()))));
    String key = "imports/" + TenantContext.requireTenantId() + "/" + jobId + "/errors.csv";
    files.put(key, report.toString().getBytes(StandardCharsets.UTF_8));
    transaction.executeWithoutResult(status ->
        jdbc.sql(
                "UPDATE core.import_jobs SET status = 'FAILED', total_rows = :total, valid_rows = :valid,"
                    + " error_rows = :errors, error_report_key = :key, finished_at = now(), updated_at = now(),"
                    + " version = version + 1 WHERE id = :id AND status = 'VALIDATING'")
            .param("total", total)
            .param("valid", Math.max(0, total - failedRows))
            .param("errors", Math.min(failedRows, total))
            .param("key", key)
            .param("id", jobId)
            .update());
  }

  private List<Map<String, String>> readFile(
      byte[] bytes, ImportType type, List<Failure> failures) {
    String text;
    try {
      text =
          StandardCharsets.UTF_8
              .newDecoder()
              .onMalformedInput(CodingErrorAction.REPORT)
              .onUnmappableCharacter(CodingErrorAction.REPORT)
              .decode(ByteBuffer.wrap(bytes))
              .toString();
    } catch (CharacterCodingException e) {
      failures.add(new Failure(1, "", "INVALID_FORMAT", "The file must be UTF-8 text."));
      return List.of();
    }
    List<List<String>> table;
    try {
      table = Csv.parse(text);
    } catch (IllegalArgumentException e) {
      failures.add(new Failure(1, "", "INVALID_FORMAT", "A quoted value is not closed."));
      return List.of();
    }
    if (table.isEmpty()) {
      failures.add(new Failure(1, "", "REQUIRED", "The file is empty."));
      return List.of();
    }
    List<String> header = table.get(0).stream().map(String::trim).toList();
    List<String> expected = type.header();
    if (!header.equals(expected)) {
      failures.add(
          new Failure(
              1, "", "INVALID_FORMAT", "The first row must be: " + String.join(",", expected)));
      return List.of();
    }
    if (table.size() == 1) {
      failures.add(new Failure(2, "", "REQUIRED", "The file has no data rows."));
      return List.of();
    }
    if (table.size() - 1 > MAX_ROWS) {
      failures.add(new Failure(1, "", "MAX_LENGTH", "At most " + MAX_ROWS + " rows per file."));
      return List.of();
    }
    List<Map<String, String>> out = new ArrayList<>();
    for (int i = 1; i < table.size(); i++) {
      List<String> cells = table.get(i);
      if (cells.size() > header.size()) {
        failures.add(
            new Failure(i + 1, "", "INVALID_FORMAT", "The row has more values than the header."));
      }
      Map<String, String> row = new LinkedHashMap<>();
      for (int c = 0; c < header.size(); c++) {
        row.put(header.get(c), c < cells.size() ? cells.get(c) : "");
      }
      out.add(row);
    }
    return List.copyOf(out);
  }

  private static String describe(String code) {
    return switch (code) {
      case "REQUIRED" -> "A value is required.";
      case "CONFLICT_DUPLICATE" -> "A row with this value already exists.";
      case "MAX_LENGTH" -> "The value is too long.";
      case "MIN_VALUE" -> "The value is too small.";
      case "MAX_VALUE" -> "The value is too large.";
      case "INVALID_FORMAT" -> "The value has the wrong format.";
      case "INVALID_REFERENCE" -> "The referenced row does not exist.";
      default -> code;
    };
  }

  private static void collect(int line, ApiException e, List<Failure> failures) {
    if (e.errors().isEmpty()) {
      failures.add(new Failure(line, "", e.code().name(), String.valueOf(e.getMessage())));
      return;
    }
    for (FieldError error : e.errors()) {
      String column = error.pointer() == null ? "" : error.pointer().replaceFirst("^/", "");
      failures.add(
          new Failure(
              line,
              column,
              error.code(),
              error.detail() == null ? describe(error.code()) : error.detail()));
    }
  }
}
