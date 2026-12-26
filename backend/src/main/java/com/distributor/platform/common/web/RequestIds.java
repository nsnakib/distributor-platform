package com.distributor.platform.common.web;

import jakarta.servlet.http.HttpServletRequest;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;

/** Request id handling (API design 5.1): echo a valid client id, else generate one. */
public final class RequestIds {

  public static final String HEADER = "X-Request-Id";
  public static final String ATTRIBUTE = RequestIds.class.getName();
  private static final Pattern VALID = Pattern.compile("^[A-Za-z0-9._-]{8,64}$");
  private static final SecureRandom RANDOM = new SecureRandom();

  private RequestIds() {}

  public static String accept(@Nullable String fromClient) {
    if (fromClient != null && VALID.matcher(fromClient).matches()) {
      return fromClient;
    }
    byte[] bytes = new byte[8];
    RANDOM.nextBytes(bytes);
    return HexFormat.of().formatHex(bytes);
  }

  public static String current(HttpServletRequest request) {
    Object id = request.getAttribute(ATTRIBUTE);
    return id instanceof String s ? s : "unknown";
  }
}
