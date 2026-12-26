package com.distributor.platform.common.idempotency;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.id.Ids;
import com.distributor.platform.common.security.CurrentUser;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.tenant.TenantContext;
import com.distributor.platform.common.web.ETags;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import org.jspecify.annotations.Nullable;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Idempotency-Key handling (API design 5.8, BE-3.05). The key row is written in its own transaction
 * before the work starts, the work runs in its own transaction, and the stored response is written
 * afterwards. A failed attempt leaves nothing behind, so its key is freed and a retry runs again; a
 * successful one is replayed for 24 hours with `Idempotent-Replayed: true`.
 */
@Component
public class Idempotency {

  /** What the work produced. */
  public record Outcome(HttpStatus status, ObjectNode body, @Nullable UUID resourceId) {}

  /** Required (`Req`) or only honoured when sent (`Opt`). */
  public enum Mode {
    REQUIRED,
    OPTIONAL
  }

  private record Stored(
      UUID id,
      UUID userId,
      String method,
      String path,
      String hash,
      String status,
      @Nullable Integer responseStatus,
      @Nullable String responseBody,
      @Nullable UUID resourceId,
      boolean expired) {}

  private final JdbcClient jdbc;
  private final JsonMapper json;
  private final Clock clock;
  private final TransactionTemplate tx;

  public Idempotency(
      JdbcClient jdbc, JsonMapper json, Clock clock, PlatformTransactionManager manager) {
    this.jdbc = jdbc;
    this.json = json;
    this.clock = clock;
    this.tx = new TransactionTemplate(manager);
  }

  public ResponseEntity<ObjectNode> run(
      HttpServletRequest request,
      @Nullable String key,
      Mode mode,
      @Nullable JsonNode requestBody,
      Supplier<Outcome> work) {
    if (key == null || key.isBlank()) {
      if (mode == Mode.REQUIRED) {
        throw new ApiException(ErrorCode.IDEMPOTENCY_KEY_REQUIRED);
      }
      return respond(work.get(), false, request);
    }
    if (key.length() > 100) {
      throw new ApiException(
          ErrorCode.IDEMPOTENCY_KEY_REQUIRED, "The Idempotency-Key is too long.");
    }
    CurrentUser caller = CurrentUsers.require();
    String method = request.getMethod();
    String path = request.getRequestURI();
    byte[] hash = sha256(requestBody == null ? "" : canonical(requestBody));
    Optional<ResponseEntity<ObjectNode>> replay =
        begin(key, caller.id(), method, path, hash, request);
    if (replay.isPresent()) {
      return replay.get();
    }
    Outcome outcome;
    try {
      outcome = work.get();
    } catch (RuntimeException e) {
      forget(key);
      throw e;
    }
    complete(key, outcome);
    return respond(outcome, false, request);
  }

  private Optional<ResponseEntity<ObjectNode>> begin(
      String key, UUID user, String method, String path, byte[] hash, HttpServletRequest request) {
    return tx.execute(status -> {
      Optional<Stored> existing = find(key, true);
      if (existing.isPresent() && existing.get().expired()) {
        jdbc.sql("DELETE FROM core.idempotency_keys WHERE id = :id")
            .param("id", existing.get().id())
            .update();
        existing = Optional.empty();
      }
      if (existing.isEmpty()) {
        int hours =
            jdbc.sql("SELECT idempotency_ttl_hours FROM core.tenant_settings")
                .query(Integer.class)
                .optional()
                .orElse(24);
        try {
          jdbc.sql(
                  "INSERT INTO core.idempotency_keys (id, tenant_id, idem_key, user_id, request_method, request_path,"
                      + " request_hash, expires_at) VALUES (:id, :tenant, :key, :user, :method, :path, :hash, :expires)")
              .param("id", Ids.newId())
              .param("tenant", TenantContext.requireTenantId())
              .param("key", key)
              .param("user", user)
              .param("method", method)
              .param("path", path)
              .param("hash", hash)
              .param("expires", Timestamp.from(clock.instant().plus(Duration.ofHours(hours))))
              .update();
        } catch (DuplicateKeyException e) {
          throw ApiException.withRetryAfter(
              ErrorCode.IDEMPOTENCY_REQUEST_IN_PROGRESS, Duration.ofSeconds(1));
        }
        return Optional.<ResponseEntity<ObjectNode>>empty();
      }
      Stored row = existing.get();
      if (!row.userId().equals(user)
          || !row.method().equals(method)
          || !row.path().equals(path)
          || !row.hash().equals(java.util.HexFormat.of().formatHex(hash))) {
        throw new ApiException(ErrorCode.IDEMPOTENCY_KEY_REUSED);
      }
      if (!row.status().equals("COMPLETED")
          || row.responseStatus() == null
          || row.responseBody() == null) {
        throw ApiException.withRetryAfter(
            ErrorCode.IDEMPOTENCY_REQUEST_IN_PROGRESS, Duration.ofSeconds(1));
      }
      ObjectNode body = (ObjectNode) json.readTree(row.responseBody());
      return Optional.of(
          respond(
              new Outcome(HttpStatus.valueOf(row.responseStatus()), body, row.resourceId()),
              true,
              request));
    });
  }

  private void complete(String key, Outcome outcome) {
    tx.executeWithoutResult(status ->
        jdbc.sql(
                "UPDATE core.idempotency_keys SET status = 'COMPLETED', response_status = :status,"
                    + " response_body = CAST(:body AS jsonb), resource_id = :resource, updated_at = now()"
                    + " WHERE idem_key = :key")
            .param("status", outcome.status().value())
            .param("body", outcome.body().toString())
            .param("resource", outcome.resourceId())
            .param("key", key)
            .update());
  }

  private void forget(String key) {
    tx.executeWithoutResult(status ->
        jdbc.sql(
                "DELETE FROM core.idempotency_keys WHERE idem_key = :key AND status = 'IN_PROGRESS'")
            .param("key", key)
            .update());
  }

  private Optional<Stored> find(String key, boolean lock) {
    return jdbc.sql(
            "SELECT id, user_id, request_method, request_path, request_hash, status, response_status,"
                + " response_body::text AS body, resource_id, expires_at < now() AS expired"
                + " FROM core.idempotency_keys WHERE idem_key = :key"
                + (lock ? " FOR UPDATE" : ""))
        .param("key", key)
        .query((rs, n) ->
            new Stored(
                UUID.fromString(rs.getString("id")),
                UUID.fromString(rs.getString("user_id")),
                rs.getString("request_method"),
                rs.getString("request_path"),
                java.util.HexFormat.of().formatHex(rs.getBytes("request_hash")),
                rs.getString("status"),
                rs.getObject("response_status") == null ? null : rs.getInt("response_status"),
                rs.getString("body"),
                rs.getString("resource_id") == null
                    ? null
                    : UUID.fromString(rs.getString("resource_id")),
                rs.getBoolean("expired")))
        .optional();
  }

  private ResponseEntity<ObjectNode> respond(
      Outcome outcome, boolean replayed, HttpServletRequest request) {
    ResponseEntity.BodyBuilder builder = ResponseEntity.status(outcome.status());
    JsonNode version = outcome.body().get("version");
    if (version != null && version.isIntegralNumber()) {
      builder.eTag(ETags.of(version.asLong()));
    }
    if (outcome.status() == HttpStatus.CREATED && outcome.resourceId() != null) {
      builder.location(
          URI.create(request.getRequestURI().replaceAll("/+$", "") + "/" + outcome.resourceId()));
    }
    if (replayed) {
      builder.header("Idempotent-Replayed", "true");
    }
    return builder.body(outcome.body());
  }

  /** SHA-256 of the canonical text of the body, as stored with a key to detect reuse. */
  public static byte[] fingerprint(@Nullable JsonNode body) {
    return sha256(body == null ? "" : canonical(body));
  }

  /** Stable text for a JSON value: object keys sorted, no whitespace. */
  static String canonical(JsonNode node) {
    if (node.isObject()) {
      List<String> names = new ArrayList<>();
      node.propertyNames().forEach(names::add);
      Collections.sort(names);
      StringBuilder out = new StringBuilder("{");
      for (String name : names) {
        if (out.length() > 1) {
          out.append(',');
        }
        out.append(quote(name)).append(':').append(canonical(node.get(name)));
      }
      return out.append('}').toString();
    }
    if (node.isArray()) {
      StringBuilder out = new StringBuilder("[");
      for (int i = 0; i < node.size(); i++) {
        if (i > 0) {
          out.append(',');
        }
        out.append(canonical(node.get(i)));
      }
      return out.append(']').toString();
    }
    return node.toString();
  }

  private static String quote(String text) {
    return "\"" + text.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
  }

  private static byte[] sha256(String text) {
    try {
      return MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
