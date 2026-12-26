package com.distributor.platform.common.web;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

/**
 * Opaque keyset cursors (API design 5.3): the last item's (createdAt, id), a hash of the filters
 * and sort, and an expiry of 24 h. A cursor used with other filters or after expiry is
 * INVALID_CURSOR.
 */
@Component
public final class CursorCodec {

  private static final Duration VALIDITY = Duration.ofHours(24);
  private final Clock clock;

  public CursorCodec(Clock clock) {
    this.clock = clock;
  }

  /** Position after which the next page starts. */
  public record Position(Instant createdAt, UUID id) {}

  public String encode(Position position, List<?> filters) {
    String raw =
        position.createdAt().toString()
            + "|"
            + position.id()
            + "|"
            + filterHash(filters)
            + "|"
            + clock.instant().plus(VALIDITY).getEpochSecond();
    return Base64.getUrlEncoder()
        .withoutPadding()
        .encodeToString(raw.getBytes(StandardCharsets.UTF_8));
  }

  public @Nullable Position decode(@Nullable String cursor, List<?> filters) {
    if (cursor == null || cursor.isBlank()) {
      return null;
    }
    try {
      String[] parts =
          new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8)
              .split("\\|", -1);
      if (parts.length != 4
          || !parts[2].equals(filterHash(filters))
          || Long.parseLong(parts[3]) < clock.instant().getEpochSecond()) {
        throw new ApiException(ErrorCode.INVALID_CURSOR);
      }
      return new Position(Instant.parse(parts[0]), UUID.fromString(parts[1]));
    } catch (IllegalArgumentException | java.time.format.DateTimeParseException e) {
      throw new ApiException(ErrorCode.INVALID_CURSOR);
    }
  }

  private static String filterHash(List<?> filters) {
    try {
      byte[] digest =
          MessageDigest.getInstance("SHA-256")
              .digest(String.valueOf(filters).getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(digest, 0, 6);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }
}
