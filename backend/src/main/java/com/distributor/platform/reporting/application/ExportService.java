package com.distributor.platform.reporting.application;

import com.distributor.platform.common.audit.AuditWriter;
import com.distributor.platform.common.crud.KeysetCursor;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.storage.FileStore;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** Asynchronous CSV exports (BE-7.01; D55): the creator sees and downloads their own jobs. */
@Service
public class ExportService {

  /** URL segment to stored type and the permission that reads the data. */
  private static final Map<String, String[]> TYPES =
      Map.of(
          "orders", new String[] {"ORDERS", "orders.read"},
          "stock-balances", new String[] {"STOCK", "stock.read"},
          "receivables", new String[] {"RECEIVABLES", "receivables.read"});

  private static final Set<String> LIST_PARAMS = Set.of("limit", "cursor");

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final KeysetCursor cursors;
  private final ExportRunner runner;
  private final FileStore files;
  private final AuditWriter audit;

  public ExportService(
      JdbcClient jdbc,
      JsonMapper json,
      KeysetCursor cursors,
      ExportRunner runner,
      FileStore files,
      AuditWriter audit) {
    this.jdbc = jdbc;
    this.json = json;
    this.cursors = cursors;
    this.runner = runner;
    this.files = files;
    this.audit = audit;
  }

  @Transactional
  public ObjectNode create(String urlType) {
    CurrentUser caller = CurrentUsers.require();
    String[] type = TYPES.get(urlType);
    if (type == null) {
      throw ApiException.notFound();
    }
    if (!caller.permissions().contains(type[1])) {
      throw new ApiException(ErrorCode.PERMISSION_DENIED);
    }
    UUID id = Ids.newId();
    jdbc.sql(
            "INSERT INTO core.export_jobs (id, tenant_id, export_type, requested_by, created_by, updated_by)"
                + " VALUES (:id, :tenant, :type, :actor, :actor, :actor)")
        .param("id", id)
        .param("tenant", TenantContext.requireTenantId())
        .param("type", type[0])
        .param("actor", caller.id())
        .update();
    audit.record(
        AuditWriter.Actor.user(caller.id()),
        "export.created",
        "export_job",
        id,
        null,
        Map.of("type", type[0]),
        null,
        null);
    TenantContext.Values context = TenantContext.current().orElseThrow().withUser(caller.id());
    TransactionSynchronizationManager.registerSynchronization(
        new TransactionSynchronization() {
          @Override
          public void afterCommit() {
            runner.submit(id, type[0], context, caller);
          }
        });
    return view(id, caller);
  }

  @Transactional(readOnly = true)
  public Page<ObjectNode> list(Map<String, String> params) {
    CurrentUser caller = CurrentUsers.require();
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
    String fingerprint = "exports";
    UUID after = null;
    String cursor = params.get("cursor");
    if (cursor != null && !cursor.isBlank()) {
      after = cursors.decode(cursor, fingerprint, 0).id();
    }
    List<UUID> ids =
        new ArrayList<>(
            jdbc.sql(
                    "SELECT id FROM core.export_jobs WHERE requested_by = :u AND (CAST(:after AS uuid) IS NULL OR id < :after)"
                        + " ORDER BY id DESC LIMIT "
                        + (limit + 1))
                .param("u", caller.id())
                .param("after", after)
                .query((rs, n) -> UUID.fromString(rs.getString(1)))
                .list());
    String next = null;
    if (ids.size() > limit) {
      ids.subList(limit, ids.size()).clear();
      next = cursors.encode(List.of(), ids.get(ids.size() - 1), fingerprint);
    }
    return new Page<>(ids.stream().map(i -> view(i, caller)).toList(), next);
  }

  @Transactional
  public ObjectNode get(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    ObjectNode node = view(id, caller);
    if (node.get("status").asString().equals("EXPIRED")) {
      throw new ApiException(ErrorCode.EXPORT_EXPIRED);
    }
    return node;
  }

  /** The stored file of a completed, unexpired job. */
  @Transactional
  public Download download(UUID id) {
    CurrentUser caller = CurrentUsers.require();
    ObjectNode node = view(id, caller);
    String status = node.get("status").asString();
    if (status.equals("EXPIRED")) {
      throw new ApiException(ErrorCode.EXPORT_EXPIRED);
    }
    if (!status.equals("COMPLETED")) {
      throw new ApiException(ErrorCode.EXPORT_NOT_READY);
    }
    String key =
        jdbc.sql("SELECT file_key FROM core.export_jobs WHERE id = :id")
            .param("id", id)
            .query(String.class)
            .single();
    String name = key.substring(key.lastIndexOf('/') + 1);
    return new Download(name, files.get(key));
  }

  /** File name and bytes of an export. */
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

  private ObjectNode view(UUID id, CurrentUser caller) {
    ObjectNode node = json.createObjectNode();
    boolean found =
        !jdbc.sql(
                "SELECT id, export_type, status, row_count, file_size_bytes, error_message, created_at, finished_at,"
                    + " expires_at, version, (status = 'COMPLETED' AND expires_at <= now()) AS lapsed"
                    + " FROM core.export_jobs WHERE id = :id AND requested_by = :u")
            .param("id", id)
            .param("u", caller.id())
            .query((rs, n) -> {
              boolean lapsed = rs.getBoolean("lapsed");
              String status = lapsed ? "EXPIRED" : rs.getString("status");
              node.put("id", rs.getString("id"));
              node.put("type", rs.getString("export_type"));
              node.put("status", status);
              long rows = rs.getLong("row_count");
              if (rs.wasNull()) {
                node.putNull("rowCount");
              } else {
                node.put("rowCount", rows);
              }
              long size = rs.getLong("file_size_bytes");
              if (rs.wasNull()) {
                node.putNull("fileSizeBytes");
              } else {
                node.put("fileSizeBytes", size);
              }
              String error = rs.getString("error_message");
              if (error == null) {
                node.putNull("errorMessage");
              } else {
                node.put("errorMessage", error);
              }
              node.put(
                  "createdAt",
                  rs.getObject("created_at", OffsetDateTime.class).toInstant().toString());
              OffsetDateTime finished = rs.getObject("finished_at", OffsetDateTime.class);
              if (finished == null) {
                node.putNull("finishedAt");
              } else {
                node.put("finishedAt", finished.toInstant().toString());
              }
              OffsetDateTime expires = rs.getObject("expires_at", OffsetDateTime.class);
              if (expires == null) {
                node.putNull("expiresAt");
              } else {
                node.put("expiresAt", expires.toInstant().toString());
              }
              if (status.equals("COMPLETED")) {
                node.put("downloadUrl", "/api/v1/exports/" + id + "/download");
              } else {
                node.putNull("downloadUrl");
              }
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
