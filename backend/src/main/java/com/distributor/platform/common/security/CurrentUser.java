package com.distributor.platform.common.security;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * The authenticated caller, from a verified access token. tenantId is null only for platform
 * admins. sessionId is the refresh-token family (claim sid).
 */
public record CurrentUser(
    UUID id,
    @Nullable UUID tenantId,
    String audience,
    List<Role> roles,
    Set<String> permissions,
    UUID sessionId,
    @Nullable UUID retailerId) {}
