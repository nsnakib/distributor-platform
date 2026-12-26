package com.distributor.platform.common.crud;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Opaque cursor for any sort order (API design 5.3): the last row's sort values and id, a hash of
 * the filters and sort, and an expiry of 24 hours. Used with other filters or after expiry it is
 * INVALID_CURSOR.
 */
@Component
public final class KeysetCursor {

  /** Where the next page starts. */
  public record Position(List<String> keys, UUID id) {}

  private static final Duration VALIDITY = Duration.ofHours(24);
  private final JsonMapper json;
  private final Clock clock;

  public KeysetCursor(JsonMapper json, Clock clock) {
    this.json = json;
    this.clock = clock;
  }

  public String encode(List<String> keys, UUID id, String filterFingerprint) {
    ObjectNode node = json.createObjectNode();
    ArrayNode array = node.putArray("k");
    keys.forEach(array::add);
    node.put("i", id.toString());
    node.put("h", hash(filterFingerprint));
    node.put("e", clock.instant().plus(VALIDITY).getEpochSecond());
    return Base64.getUrlEncoder()
        .withoutPadding()
        .encodeToString(node.toString().getBytes(StandardCharsets.UTF_8));
  }

  public Position decode(String cursor, String filterFingerprint, int keyCount) {
    try {
      JsonNode node =
          json.readTree(new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8));
      List<String> keys = node.get("k").valueStream().map(JsonNode::asString).toList();
      if (keys.size() != keyCount
          || !node.get("h").asString().equals(hash(filterFingerprint))
          || node.get("e").asLong() < clock.instant().getEpochSecond()) {
        throw new ApiException(ErrorCode.INVALID_CURSOR);
      }
      return new Position(keys, UUID.fromString(node.get("i").asString()));
    } catch (RuntimeException e) {
      if (e instanceof ApiException api) {
        throw api;
      }
      throw new ApiException(ErrorCode.INVALID_CURSOR);
    }
  }

  private static String hash(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)),
              0,
              6);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
