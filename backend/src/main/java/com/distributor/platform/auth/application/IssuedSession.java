package com.distributor.platform.auth.application;

import java.time.Instant;
import org.jspecify.annotations.Nullable;

/**
 * A signed-in session. refreshToken is null when no new cookie must be set (a parallel refresh in
 * the rotation grace window); the CSRF token is always renewed together with the refresh cookie.
 */
public record IssuedSession(
    String accessToken,
    long expiresIn,
    @Nullable String refreshToken,
    @Nullable Instant refreshExpiresAt,
    @Nullable String csrfToken,
    SessionUserView user) {}
