package com.distributor.platform.imports.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.security.Permissions;
import com.distributor.platform.common.storage.FileStore;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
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
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Upload, list, read, cancel and download for catalogue CSV imports. */
@Service
public class ImportService {

  /** A file to send back. */
  public static final class Download {
    private final String fileName;
    private final byte[] content;

    Download(String fileName, byte[] content) {
      this.fileName = fileName;
      this.content = content.clone();
    }

    public String fileName() {
      return fileName;
    }

    public byte[] content() {
      return content.clone();
    }
  }

  private static final String ANY_IMPORT =
      "hasAnyAuthority('"
          + Permissions.IMPORTS_CATALOGUE
          + "','"
          + Permissions.IMPORTS_OPENING_STOCK
          + "','"
          + Permissions.IMPORTS_OPENING_BALANCES
          + "')";
  private static final Set<String> LIST_PARAMS = Set.of("type", "status", "limit", "cursor");
  private static final String COLUMNS =
      "id, import_type, status, file_key, total_rows, valid_rows, error_rows, error_report_key, created_at, finished_at";

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final FileStore files;
  private final ImportRunner runner;
  private final AuditWriter audit;
  private final KeysetCursor cursors;
  private final Clock clock;

  public ImportService(
      JdbcClient jdbc,
      JsonMapper json,
      FileStore files,
      ImportRunner runner,
      AuditWriter audit,
      KeysetCursor cursors,
      Clock clock) {
    this.clock = clock;
    this.jdbc = jdbc;
    this.json = json;
    this.files = files;
    this.runner = runner;
    this.audit = audit;
    this.cursors = cursors;
  }

  @PreAuthorize(ANY_IMPORT)
  public Download template(String slug) {
    ImportType type = type(slug);
    requireAllowed(type, CurrentUsers.require());
    String content = Csv.line(type.header()) + Csv.line(type.example());
    return new Download(type.slug() + "-template.csv", content.getBytes(StandardCharsets.UTF_8));
  }

  @PreAuthorize(ANY_IMPORT)
  @Transactional
  public ObjectNode create(
      String slug,
      @Nullable String originalName,
      byte[] content,
      @Nullable String idempotencyKey,
      @Nullable UUID warehouseId) {
    ImportType type = type(slug);
    CurrentUser caller = CurrentUsers.require();
    requireAllowed(type, caller);
    if (type.isOpening()) {
      LocalDate goLive =
          jdbc.sql("SELECT go_live_date FROM core.tenant_settings")
              .query((rs, n) -> rs.getDate(1) == null ? null : rs.getDate(1).toLocalDate())
              .optional()
              .orElse(null);
      if (goLive != null && !LocalDate.now(clock).isBefore(goLive)) {
        throw new ApiException(ErrorCode.OPENING_IMPORT_AFTER_GO_LIVE);
      }
    }
    UUID warehouse = null;
    if (type == ImportType.OPENING_STOCK) {
      if (warehouseId == null) {
        throw ApiException.validation(FieldError.atPointer("/warehouseId", "REQUIRED", null));
      }
      boolean exists =
          jdbc.sql(
                  "SELECT EXISTS (SELECT 1 FROM core.warehouses WHERE id = :id AND status = 'ACTIVE')")
              .param("id", warehouseId)
              .query(Boolean.class)
              .single();
      if (!exists) {
        throw ApiException.validation(
            FieldError.atPointer(
                "/warehouseId", "INVALID_REFERENCE", "The warehouse is not available."));
      }
      warehouse = warehouseId;
    }
    if (idempotencyKey == null || idempotencyKey.isBlank() || idempotencyKey.length() > 255) {
      throw new ApiException(ErrorCode.IDEMPOTENCY_KEY_REQUIRED);
    }
    if (content.length == 0) {
      throw ApiException.validation(
          FieldError.atPointer("/file", "REQUIRED", "The file is empty."));
    }
    byte[] sha = sha256(content);
    // The same file uploaded again while it is still running is the same job (a retry).
    List<UUID> running =
        jdbc.sql(
                "SELECT id FROM core.import_jobs WHERE import_type = :type AND file_sha256 = :sha"
                    + " AND status IN ('QUEUED','VALIDATING') ORDER BY created_at DESC LIMIT 1")
            .param("type", type.name())
            .param("sha", sha)
            .query((rs, n) -> UUID.fromString(rs.getString(1)))
            .list();
    if (!running.isEmpty()) {
      return load(running.get(0));
    }
    boolean done =
        jdbc.sql(
                "SELECT EXISTS (SELECT 1 FROM core.import_jobs WHERE import_type = :type AND file_sha256 = :sha AND status = 'COMPLETED')")
            .param("type", type.name())
            .param("sha", sha)
            .query(Boolean.class)
            .single();
    if (done) {
      throw new ApiException(ErrorCode.CONFLICT_DUPLICATE, "This file was already imported.");
    }
    UUID id = Ids.newId();
    UUID tenant = TenantContext.requireTenantId();
    String key = "imports/" + tenant + "/" + id + "/" + safeName(originalName, type);
    files.put(key, content);
    jdbc.sql(
            "INSERT INTO core.import_jobs (id, tenant_id, import_type, warehouse_id, file_key, file_sha256,"
                + " requested_by, created_by, updated_by) VALUES (:id, :tenant, :type, :warehouse, :key, :sha, :actor,"
                + " :actor, :actor)")
        .param("id", id)
        .param("tenant", tenant)
        .param("type", type.name())
        .param("warehouse", warehouse)
        .param("key", key)
        .param("sha", sha)
        .param("actor", caller.id())
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "import.created",
        "import_job",
        id,
        null,
        Map.of("type", type.name()),
        null,
        null);
    TenantContext.Values context = TenantContext.current().orElseThrow().withUser(caller.id());
    TransactionSynchronizationManager.registerSynchronization(
        new TransactionSynchronization() {
          @Override
          public void afterCommit() {
            runner.submit(id, type, context, caller);
          }
        });
    return load(id);
  }

  @PreAuthorize(ANY_IMPORT)
  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    for (String name : params.keySet()) {
      if (!LIST_PARAMS.contains(name)) {
        throw ApiException.validation(
            FieldError.atParameter(name, "UNKNOWN_FIELD", "This filter does not exist."));
      }
    }
    int limit;
    try {
      limit =
          Limits.pageSize(
              params.containsKey("limit") ? Integer.valueOf(params.get("limit")) : null);
    } catch (NumberFormatException e) {
      throw ApiException.validation(FieldError.atParameter("limit", "INVALID_FORMAT", null));
    }
    StringBuilder where = new StringBuilder("true");
    Map<String, Object> binds = new java.util.LinkedHashMap<>();
    String typeParam = params.get("type");
    if (typeParam != null) {
      try {
        binds.put("type", ImportType.valueOf(typeParam).name());
      } catch (IllegalArgumentException e) {
        throw ApiException.validation(FieldError.atParameter("type", "INVALID_VALUE", null));
      }
      where.append(" AND import_type = :type");
    }
    String statusParam = params.get("status");
    if (statusParam != null) {
      if (!Set.of("QUEUED", "VALIDATING", "FAILED", "COMPLETED", "CANCELLED")
          .contains(statusParam)) {
        throw ApiException.validation(FieldError.atParameter("status", "INVALID_VALUE", null));
      }
      binds.put("status", statusParam);
      where.append(" AND status = :status");
    }
    String fingerprint = "imports|" + typeParam + "|" + statusParam;
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      KeysetCursor.Position position = cursors.decode(cursor, fingerprint, 0);
      binds.put("after", position.id());
      where.append(" AND id < :after");
    }
    List<ObjectNode> rows =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT "
                        + COLUMNS
                        + " FROM core.import_jobs WHERE "
                        + where
                        + " ORDER BY id DESC LIMIT "
                        + (limit + 1))
                .params(binds)
                .query((rs, n) -> view(rs))
                .list());
    String next = null;
    if (rows.size() > limit) {
      rows.subList(limit, rows.size()).clear();
      next =
          cursors.encode(
              List.of(),
              UUID.fromString(rows.get(rows.size() - 1).get("id").asString()),
              fingerprint);
    }
    return new Page<>(rows, next);
  }

  @PreAuthorize(ANY_IMPORT)
  @Transactional(readOnly = true)
  public ObjectNode get(UUID id) {
    return load(id);
  }

  @PreAuthorize(ANY_IMPORT)
  @Transactional
  public ObjectNode cancel(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    String status =
        jdbc.sql("SELECT status FROM core.import_jobs WHERE id = :id FOR UPDATE")
            .param("id", id)
            .query(String.class)
            .optional()
            .orElseThrow(ApiException::notFound);
    if (status.equals("CANCELLED")) {
      return load(id);
    }
    if (!status.equals("QUEUED") && !status.equals("VALIDATING")) {
      throw new ApiException(ErrorCode.IMPORT_NOT_CANCELLABLE);
    }
    jdbc.sql(
            "UPDATE core.import_jobs SET status = 'CANCELLED', finished_at = now(), updated_at = now(),"
                + " updated_by = :actor, version = version + 1 WHERE id = :id")
        .param("actor", caller.id())
        .param("id", id)
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "import.cancelled",
        "import_job",
        id,
        Map.of("status", status),
        Map.of("status", "CANCELLED"),
        null,
        null);
    return load(id);
  }

  @PreAuthorize(ANY_IMPORT)
  @Transactional(readOnly = true)
  public Download errorReport(UUID id) {
    String key =
        jdbc.sql("SELECT error_report_key FROM core.import_jobs WHERE id = :id")
            .param("id", id)
            .query((rs, n) -> rs.getString(1))
            .optional()
            .orElseThrow(ApiException::notFound);
    if (key == null) {
      throw ApiException.notFound();
    }
    return new Download("import-" + id + "-errors.csv", files.get(key));
  }

  private ObjectNode load(UUID id) {
    return jdbc.sql("SELECT " + COLUMNS + " FROM core.import_jobs WHERE id = :id")
        .param("id", id)
        .query((rs, n) -> view(rs))
        .optional()
        .orElseThrow(ApiException::notFound);
  }

  private ObjectNode view(ResultSet rs) throws SQLException {
    ObjectNode node = json.createObjectNode();
    String id = rs.getString("id");
    node.put("id", id);
    node.put("type", rs.getString("import_type"));
    node.put("status", rs.getString("status"));
    String key = rs.getString("file_key");
    node.put("fileName", key.substring(key.lastIndexOf('/') + 1));
    node.put("rowsTotal", rs.getInt("total_rows"));
    node.put("rowsProcessed", rs.getInt("valid_rows"));
    node.put("rowsFailed", rs.getInt("error_rows"));
    if (rs.getString("error_report_key") == null) {
      node.putNull("errorReportUrl");
    } else {
      node.put("errorReportUrl", "/api/v1/imports/" + id + "/error-report");
    }
    node.put("createdAt", rs.getObject("created_at", OffsetDateTime.class).toInstant().toString());
    OffsetDateTime finished = rs.getObject("finished_at", OffsetDateTime.class);
    if (finished == null) {
      node.putNull("completedAt");
    } else {
      node.put("completedAt", finished.toInstant().toString());
    }
    return node;
  }

  /** Each family of imports has its own permission (design 4.2). */
  private static void requireAllowed(ImportType type, CurrentUser caller) {
    String needed =
        switch (type) {
          case OPENING_STOCK -> Permissions.IMPORTS_OPENING_STOCK;
          case OPENING_BALANCES -> Permissions.IMPORTS_OPENING_BALANCES;
          default -> Permissions.IMPORTS_CATALOGUE;
        };
    if (!caller.permissions().contains(needed)) {
      throw new ApiException(ErrorCode.IMPORT_TYPE_NOT_ALLOWED);
    }
  }

  private static ImportType type(String slug) {
    return ImportType.fromSlug(slug).orElseThrow(ApiException::notFound);
  }

  private static String safeName(@Nullable String original, ImportType type) {
    String name =
        original == null
            ? ""
            : original.substring(
                Math.max(original.lastIndexOf('/'), original.lastIndexOf('\\')) + 1);
    name = name.replaceAll("[^A-Za-z0-9._-]", "_");
    if (name.isBlank() || name.startsWith(".")) {
      name = type.slug() + ".csv";
    }
    return name.length() > 100 ? name.substring(name.length() - 100) : name;
  }

  private static byte[] sha256(byte[] content) {
    try {
      return MessageDigest.getInstance("SHA-256").digest(content);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
