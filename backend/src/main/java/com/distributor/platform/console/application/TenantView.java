package com.distributor.platform.console.application;

import java.time.Instant;
import java.util.UUID;

/** A tenant as the platform console sees it (schema Tenant). */
public record TenantView(
    UUID id,
    String slug,
    String name,
    String country,
    String region,
    String cell,
    String timeZone,
    String currency,
    String locale,
    String plan,
    String status,
    Instant createdAt) {}
