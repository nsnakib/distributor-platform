package com.distributor.platform.common.web;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/** Strong ETags from the row version (API design 5.7). */
public final class ETags {

  private ETags() {}

  public static String of(long version) {
    return "\"" + version + "\"";
  }

  /** Parses If-Match; 428 when missing, 412 with the current version when it does not match. */
  public static void requireMatch(@Nullable String ifMatch, long currentVersion) {
    if (ifMatch == null || ifMatch.isBlank()) {
      throw new ApiException(ErrorCode.PRECONDITION_REQUIRED);
    }
    String value = ifMatch.trim();
    if (value.startsWith("W/")) {
      value = value.substring(2);
    }
    value = value.replace("\"", "");
    if (!value.equals(Long.toString(currentVersion))) {
      throw ApiException.withData(
          ErrorCode.VERSION_CONFLICT, Map.of("currentVersion", currentVersion));
    }
  }
}
