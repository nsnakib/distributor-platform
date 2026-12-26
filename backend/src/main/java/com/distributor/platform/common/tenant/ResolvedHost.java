package com.distributor.platform.common.tenant;

import org.jspecify.annotations.Nullable;

/**
 * The request host, parsed. {@code origin} is what a browser on this host sends as Origin, so state
 * changing requests are compared with it (API design 3.3).
 */
public record ResolvedHost(HostSurface surface, @Nullable String slug, String origin) {}
