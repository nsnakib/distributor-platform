package com.distributor.platform.auth.api;

import com.distributor.platform.auth.application.IssuedSession;
import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;

/**
 * The two session cookies (API design 3.2): host-only (__Host- prefix: Secure, Path=/, no Domain),
 * SameSite=Strict. The refresh cookie is HttpOnly; the CSRF cookie is readable by the SPA, which
 * echoes it in X-CSRF-Token (double submit, 3.3).
 */
@Component
final class SessionCookies {

  static final String REFRESH = "__Host-rt";
  static final String CSRF = "__Host-csrf";
  static final String CSRF_HEADER = "X-CSRF-Token";

  private final Clock clock;

  SessionCookies(Clock clock) {
    this.clock = clock;
  }

  /** Adds Set-Cookie headers for a new or rotated session. */
  void write(ResponseEntity.BodyBuilder response, IssuedSession session) {
    String refresh = session.refreshToken();
    Instant expires = session.refreshExpiresAt();
    String csrf = session.csrfToken();
    if (refresh == null || expires == null || csrf == null) {
      return;
    }
    Duration maxAge = Duration.between(clock.instant(), expires);
    response.header(HttpHeaders.SET_COOKIE, cookie(REFRESH, refresh, maxAge, true).toString());
    response.header(HttpHeaders.SET_COOKIE, cookie(CSRF, csrf, maxAge, false).toString());
  }

  void clear(ResponseEntity.HeadersBuilder<?> response) {
    response.header(HttpHeaders.SET_COOKIE, cookie(REFRESH, "", Duration.ZERO, true).toString());
    response.header(HttpHeaders.SET_COOKIE, cookie(CSRF, "", Duration.ZERO, false).toString());
  }

  static @Nullable String read(HttpServletRequest request, String name) {
    Cookie[] cookies = request.getCookies();
    if (cookies == null) {
      return null;
    }
    for (Cookie cookie : cookies) {
      if (name.equals(cookie.getName())) {
        return cookie.getValue();
      }
    }
    return null;
  }

  /** X-CSRF-Token must equal the CSRF cookie (constant-time); else 403 CSRF_TOKEN_INVALID. */
  static void requireCsrf(HttpServletRequest request) {
    String cookie = read(request, CSRF);
    String header = request.getHeader(CSRF_HEADER);
    if (cookie == null
        || header == null
        || cookie.isEmpty()
        || !MessageDigest.isEqual(
            cookie.getBytes(StandardCharsets.UTF_8), header.getBytes(StandardCharsets.UTF_8))) {
      throw new ApiException(ErrorCode.CSRF_TOKEN_INVALID);
    }
  }

  private static ResponseCookie cookie(
      String name, String value, Duration maxAge, boolean httpOnly) {
    return ResponseCookie.from(name, value)
        .path("/")
        .secure(true)
        .httpOnly(httpOnly)
        .sameSite("Strict")
        .maxAge(maxAge)
        .build();
  }
}
