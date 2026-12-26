package com.distributor.platform.auth.application;

import org.jspecify.annotations.Nullable;

/** Where a request came from, for rate limits, sessions and the audit log. */
public record ClientInfo(@Nullable String ip, @Nullable String userAgent) {}
